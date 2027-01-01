import CryptoKit
import Foundation
import Security

/// Why there is no answer that can be used.
enum ServerProblem: Error, Equatable {
    /// None came.
    case unreached
    /// It cannot just now: too many requests, something failed, or the answer was not from Kairoscope. Nothing is known then.
    case unavailable
    /// This token is no good. Only get-session says for sure (who).
    case signedOut
    /// It does not know the place any more. Read from the beginning.
    case badSince
    /// Signing in did not work, by its code.
    case refused(String)
}

/// What became of a change to an entry.
enum Saved: Sendable {
    case saved(TheirEntry)
    /// Someone saved another one since, or an answer got lost. This is what there is now.
    case elsewhere(TheirEntry)
    case deleted
}
/// What became of an entry that was to go.
enum Ended: Sendable {
    case deleted
    /// It has another version by now, and nothing was deleted. This is what it is.
    case elsewhere(TheirEntry)
    /// Another device is sending a photo for it, which nobody here has seen. Nothing was deleted, and it is asked again later.
    case awaitsPhoto
}
/// What became of a photo that the account was asked to take.
enum Placed: Sendable {
    case kept(TheirPhoto)
    /// It waits for its small copy.
    case waits(Upload)
    /// Another device is sending the whole photo. This one comes again later, and never ends what the other began.
    case awaitsWhole
    /// The photo, or the entry it was for.
    case deleted(String)
}
enum Named: Sendable {
    case saved(TheirPhoto), elsewhere(TheirPhoto)
    /// It is not there, or not any more. The next reading says so.
    case gone
}
/// Where a small copy goes. The address is the key to it, so it is never written down.
struct Upload: Sendable {
    let url: URL
    var method = "PUT"
    var headers: [String: String] = [:]
}

/// What the app asks of Kairoscope (src/app/api/v1/API.md). A made-up one is in the checks.
protocol Server: Sendable {
    func trade(code: String, verifier: String) async throws -> (token: String, member: Member)
    /// Nil only when the server says that nobody is signed in with it. This also renews it.
    func who(_ token: String) async throws -> Member?
    func signOut(_ token: String) async throws
    func entries(since: String?, _ token: String) async throws -> News<TheirEntry>
    func photos(since: String?, _ token: String) async throws -> News<TheirPhoto>
    /// Where each can be fetched. One that is not there any more is left out.
    func links(_ ids: [String], full: Bool, _ token: String) async throws -> [String: URL]
    /// A small copy.
    func file(_ link: URL) async throws -> Data
    /// A full photo, as a file that the one who asked has to erase.
    func largeFile(_ link: URL) async throws -> URL

    // What goes there. Each of these may be asked again with no harm.
    func save(_ id: String, _ content: Content, version: Int?, _ who: Sender) async throws -> Saved
    /// Only while it has that version, and no photo is on its way to it.
    func delete(entry: String, version: Int, _ who: Sender) async throws -> Ended
    /// What it still is when it was not empty, and then it stays.
    func deleteIfEmpty(entry: String, _ who: Sender) async throws -> TheirEntry?
    func add(_ photo: PhotoToSend, smallBytes: Int, _ who: Sender) async throws -> Placed
    func upload(_ small: Data, to place: Upload) async throws
    func name(photo: String, libraryId: String, version: Int, _ who: Sender) async throws -> Named
    func delete(photo: String, _ who: Sender) async throws
}
/// Whose it is that is sent, and what they are signed in with. The server takes it only if both are the same person.
struct Sender: Sendable {
    let person: String
    let token: String
}

/// What the phone signs in with. Nil only when there is none, and it throws when that cannot be told.
protocol Keys: Sendable {
    func token(of person: String) throws -> String?
    func keep(_ token: String, of person: String) throws
    /// Every one but that person's.
    func drop(but person: String?)
}

struct Kairoscope: Server {
    /// Nothing that comes is written anywhere by the system, and no cookie is kept or sent.
    private static func session(wait: Double) -> URLSession {
        let setup = URLSessionConfiguration.ephemeral
        (setup.httpCookieStorage, setup.urlCache, setup.urlCredentialStorage) = (nil, nil, nil)
        setup.httpShouldSetCookies = false
        setup.timeoutIntervalForRequest = wait
        return URLSession(configuration: setup)
    }
    private static let asks = session(wait: 15)
    /// Files, which come from elsewhere. These never see the token.
    private static let fetches = session(wait: 30)

    let base: URL
    private static let live = URL(string: "https://kairoscope.alexhagemeister.dev")!
    /// What the build says (Base.xcconfig). Without encryption only on this Mac, and only in a Debug build.
    static var here: Kairoscope {
        guard let text = Bundle.main.object(forInfoDictionaryKey: "KairoscopeServer") as? String, let base = URL(string: text), base.host() != nil else { return Kairoscope(base: live) }
        #if DEBUG
        if base.scheme == "http", base.host() == "localhost" { return Kairoscope(base: base) }
        #endif
        return Kairoscope(base: base.scheme == "https" ? base : live)
    }
    /// Who stands in for Google, and nil for Google.
    static var test: String? {
        #if DEBUG
        if let name = Bundle.main.object(forInfoDictionaryKey: "KairoscopeTestPerson") as? String, !name.isEmpty, here.base.host() == "localhost" { return name }
        #endif
        return nil
    }

    private func ask(_ path: String, since: String? = nil, post body: [String: Any]? = nil, isPost: Bool = false, _ token: String? = nil) async throws -> Any {
        var parts = URLComponents(url: base.appending(path: path), resolvingAgainstBaseURL: false)!
        if let since { parts.queryItems = [URLQueryItem(name: "since", value: since)] }
        var request = URLRequest(url: parts.url!)
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if isPost || body != nil { request.httpMethod = "POST" }
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (status, answer) = try await Kairoscope.answer(to: request)
        guard status != 200 else {
            guard let answer else { throw ServerProblem.unavailable }
            return answer
        }
        throw Kairoscope.problem(status, answer)
    }
    private static func answer(to request: URLRequest) async throws -> (status: Int, answer: Any?) {
        // What URLSession says of a failure holds the address, so it goes no further than here.
        guard let (data, response) = try? await asks.data(for: request), let status = (response as? HTTPURLResponse)?.statusCode else { throw none() }
        return (status, try? JSONSerialization.jsonObject(with: data, options: .fragmentsAllowed))
    }
    private static func problem(_ status: Int, _ answer: Any?) -> ServerProblem {
        switch (answer as? [String: Any])?["error"] as? String {
        case "signed_out": .signedOut
        case "bad_since": .badSince
        case let code? where (400..<500).contains(status) && status != 429: .refused(code)
        default: .unavailable
        }
    }
    /// A change. Gives what it says, and the code where it was refused, which not every time is a failure.
    private func tell(_ method: String, _ path: String, _ body: [String: Any]? = nil, _ who: Sender, _ query: [URLQueryItem] = []) async throws -> (code: String?, answer: [String: Any]) {
        var request = URLRequest(url: base.appending(path: "api/v1/" + path).appending(queryItems: query))
        request.httpMethod = method
        request.setValue("Bearer \(who.token)", forHTTPHeaderField: "Authorization")
        request.setValue(who.person, forHTTPHeaderField: "Kairoscope-User")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (status, answer) = try await Kairoscope.answer(to: request)
        guard let answer = answer as? [String: Any] else { throw ServerProblem.unavailable }
        guard status != 200 else { return (nil, answer) }
        guard case .refused(let code) = Kairoscope.problem(status, answer) else { throw Kairoscope.problem(status, answer) }
        return (code, answer)
    }

    /// No answer came. Of what nobody waits for any more, that says nothing.
    private static func none() -> Error { Task.isCancelled ? CancellationError() : ServerProblem.unreached }

    func trade(code: String, verifier: String) async throws -> (token: String, member: Member) {
        let answer = try await ask("api/auth/native/token", post: ["code": code, "verifier": verifier]) as? [String: Any]
        guard let token = answer?["token"] as? String, let member = Kairoscope.member(answer) else { throw ServerProblem.unavailable }
        return (token, member)
    }
    private static func member(_ answer: [String: Any]?) -> Member? {
        guard let user = answer?["user"] as? [String: Any], let id = user["id"] as? String else { return nil }
        return Member(id: id, email: user["email"] as? String ?? "")
    }
    func who(_ token: String) async throws -> Member? {
        let answer = try await ask("api/auth/get-session", token)
        if answer is NSNull { return nil }
        guard let member = Kairoscope.member(answer as? [String: Any]) else { throw ServerProblem.unavailable }
        return member
    }
    func signOut(_ token: String) async throws { _ = try await ask("api/auth/sign-out", isPost: true, token) }

    func entries(since: String?, _ token: String) async throws -> News<TheirEntry> {
        try Kairoscope.news(try await ask("api/v1/entries", since: since, token), "entries", Kairoscope.entry)
    }
    func photos(since: String?, _ token: String) async throws -> News<TheirPhoto> {
        try Kairoscope.news(try await ask("api/v1/photos", since: since, token), "photos", Kairoscope.photo)
    }
    private static func entry(_ one: [String: Any]) -> TheirEntry? {
        guard let id = one["id"] as? String, let timing = one["timing"].flatMap(Kairoscope.text), let version = one["version"] as? Int else { return nil }
        let words = (one["words"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        return TheirEntry(id: id, name: one["name"] as? String ?? "", words: words, timing: timing, version: version, changedAt: one["changedAt"] as? String ?? "")
    }
    private static func photo(_ one: [String: Any]) -> TheirPhoto? {
        guard let id = one["id"] as? String, let entry = one["entryId"] as? String, let version = one["version"] as? Int, let place = one["place"] as? Double,
              let type = one["type"] as? String, let bytes = one["bytes"] as? Int, let width = one["width"] as? Int, let height = one["height"] as? Int, let fullKept = one["fullKept"] as? Bool else { return nil }
        return TheirPhoto(id: id, entry: entry, place: place, taken: one["taken"].flatMap(Kairoscope.text), type: type, bytes: bytes, width: width, height: height,
                          fullKept: fullKept, libraryId: one["libraryId"] as? String, version: version, changedAt: one["changedAt"] as? String ?? "")
    }
    /// A date goes through as it is, and nothing in Swift reads one.
    private static func text(_ date: Any) -> String? {
        guard date is [String: Any] else { return nil }
        return (try? JSONSerialization.data(withJSONObject: date, options: [.sortedKeys, .withoutEscapingSlashes])).flatMap { String(data: $0, encoding: .utf8) }
    }
    /// Whole or not at all. To leave out what could not be read would lose it for good, since the place would be written down after it.
    private static func news<Item>(_ answer: Any, _ name: String, _ read: ([String: Any]) -> Item?) throws -> News<Item> {
        guard let all = answer as? [String: Any], let items = all[name] as? [[String: Any]], let gone = all["deleted"] as? [[String: Any]], let next = all["next"] as? String, let hasMore = all["more"] as? Bool else { throw ServerProblem.unavailable }
        return News(items: try items.map { one in
            guard let item = read(one) else { throw ServerProblem.unavailable }
            return item
        }, gone: try gone.map { one in
            guard let id = one["id"] as? String else { throw ServerProblem.unavailable }
            return (id, one["deletedAt"] as? String ?? "")
        }, next: next, hasMore: hasMore)
    }

    func links(_ ids: [String], full: Bool, _ token: String) async throws -> [String: URL] {
        let answer = try await ask("api/v1/photos/links", post: ["copy": full ? "full" : "small", "ids": ids], token) as? [String: Any]
        guard let links = answer?["links"] as? [String: [String: Any]] else { throw ServerProblem.unavailable }
        return links.compactMapValues { ($0["url"] as? String).flatMap(URL.init(string:)) }
    }
    func file(_ link: URL) async throws -> Data {
        guard let (data, response) = try? await Kairoscope.fetches.data(from: link) else { throw Kairoscope.none() }
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw ServerProblem.unavailable }
        return data
    }
    func largeFile(_ link: URL) async throws -> URL {
        guard let (file, response) = try? await Kairoscope.fetches.download(from: link) else { throw Kairoscope.none() }
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            try? FileManager.default.removeItem(at: file)
            throw ServerProblem.unavailable
        }
        return file
    }

    // MARK: what goes there

    private static func date(_ text: String) throws -> Any { try JSONSerialization.jsonObject(with: Data(text.utf8)) }
    private static func read<T>(_ answer: [String: Any], _ name: String, _ read: ([String: Any]) -> T?) throws -> T {
        guard let one = (answer[name] as? [String: Any]).flatMap(read) else { throw ServerProblem.unavailable }
        return one
    }

    func save(_ id: String, _ content: Content, version: Int?, _ who: Sender) async throws -> Saved {
        var body: [String: Any] = ["name": content.name, "timing": try Kairoscope.date(content.timing)]
        if let words = content.words { body["words"] = words }
        if let version { body["version"] = version }
        let (code, answer) = try await tell("PUT", "entries/\(id)", body, who)
        switch code {
        case nil: return .saved(try Kairoscope.read(answer, "entry", Kairoscope.entry))
        case "changed_elsewhere": return .elsewhere(try Kairoscope.read(answer, "entry", Kairoscope.entry))
        case "deleted": return .deleted
        case let code?: throw ServerProblem.refused(code)
        }
    }
    func delete(entry: String, version: Int, _ who: Sender) async throws -> Ended {
        let (code, answer) = try await tell("DELETE", "entries/\(entry)", nil, who, [URLQueryItem(name: "version", value: String(version))])
        switch code {
        case "changed_elsewhere": return .elsewhere(try Kairoscope.read(answer, "entry", Kairoscope.entry))
        case "photo_expected": return .awaitsPhoto
        case let code?: throw ServerProblem.refused(code)
        case nil:
            guard answer["deleted"] is [String: Any] else { throw ServerProblem.unavailable }
            return .deleted
        }
    }
    func delete(photo: String, _ who: Sender) async throws { try await delete("photos/\(photo)", who) }
    private func delete(_ path: String, _ who: Sender) async throws {
        let (code, answer) = try await tell("DELETE", path, nil, who)
        if let code { throw ServerProblem.refused(code) }
        guard answer["deleted"] is [String: Any] else { throw ServerProblem.unavailable }
    }
    func deleteIfEmpty(entry: String, _ who: Sender) async throws -> TheirEntry? {
        let (code, answer) = try await tell("DELETE", "entries/\(entry)/if-empty", nil, who)
        if let code { throw ServerProblem.refused(code) }
        return answer["deleted"] is [String: Any] ? nil : try Kairoscope.read(answer, "entry", Kairoscope.entry)
    }
    /// The photo itself stays in the library, and there is no way here to send it (`fullKept`).
    func add(_ photo: PhotoToSend, smallBytes: Int, _ who: Sender) async throws -> Placed {
        var body: [String: Any] = ["entryId": photo.entry, "place": photo.place, "type": photo.type, "bytes": photo.bytes, "width": photo.width, "height": photo.height, "smallBytes": smallBytes, "fullKept": false]
        if let taken = photo.taken { body["taken"] = try Kairoscope.date(taken) }
        if let name = photo.libraryId { body["libraryId"] = name }
        let (code, answer) = try await tell("PUT", "photos/\(photo.id)", body, who)
        switch code {
        case nil: break
        case "full_expected": return .awaitsWhole
        case "deleted": return .deleted(answer["id"] as? String ?? photo.id)
        case let code?: throw ServerProblem.refused(code)
        }
        if answer["photo"] != nil { return .kept(try Kairoscope.read(answer, "photo", Kairoscope.photo)) }
        // Only the small copy was offered, and whatever else is asked for is not sent.
        guard let uploads = answer["uploads"] as? [[String: Any]], uploads.count == 1, let one = uploads.first, one["copy"] as? String == "small",
              let url = (one["url"] as? String).flatMap(URL.init(string:)), let method = one["method"] as? String else { throw ServerProblem.unavailable }
        return .waits(Upload(url: url, method: method, headers: one["headers"] as? [String: String] ?? [:]))
    }
    func upload(_ small: Data, to place: Upload) async throws {
        var request = URLRequest(url: place.url)
        request.httpMethod = place.method
        for (name, value) in place.headers { request.setValue(value, forHTTPHeaderField: name) }
        guard let (_, response) = try? await Kairoscope.fetches.upload(for: request, from: small) else { throw Kairoscope.none() }
        // 412 says that it is there already, from an earlier try.
        guard let status = (response as? HTTPURLResponse)?.statusCode, (200..<300).contains(status) || status == 412 else { throw ServerProblem.unavailable }
    }
    func name(photo: String, libraryId: String, version: Int, _ who: Sender) async throws -> Named {
        let (code, answer) = try await tell("PATCH", "photos/\(photo)", ["libraryId": libraryId, "version": version], who)
        switch code {
        case nil: return .saved(try Kairoscope.read(answer, "photo", Kairoscope.photo))
        case "changed_elsewhere": return .elsewhere(try Kairoscope.read(answer, "photo", Kairoscope.photo))
        case "deleted", "no_photo": return .gone
        case let code?: throw ServerProblem.refused(code)
        }
    }
}

/// The Keychain, for this phone only. What is in there outlives the app, and an app that was installed anew knows of nobody, so what is
/// left from before is dropped (Account).
struct Keychain: Keys {
    private static let service = "session"
    private static func all(_ person: String?) -> [CFString: Any] {
        var what: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: service]
        if let person { what[kSecAttrAccount] = person }
        return what
    }
    struct Problem: Error { let status: OSStatus }

    func token(of person: String) throws -> String? {
        var what = Keychain.all(person)
        what[kSecReturnData] = true
        var found: CFTypeRef?
        switch SecItemCopyMatching(what as CFDictionary, &found) {
        case errSecSuccess: return (found as? Data).flatMap { String(data: $0, encoding: .utf8) }
        case errSecItemNotFound: return nil
        case let status: throw Problem(status: status)
        }
    }
    func keep(_ token: String, of person: String) throws {
        SecItemDelete(Keychain.all(person) as CFDictionary)
        var what = Keychain.all(person)
        what[kSecValueData] = Data(token.utf8)
        what[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(what as CFDictionary, nil)
        if status != errSecSuccess { throw Problem(status: status) }
    }
    func drop(but person: String?) {
        var what = Keychain.all(nil)
        what[kSecReturnAttributes] = true
        what[kSecMatchLimit] = kSecMatchLimitAll
        var found: CFTypeRef?
        guard SecItemCopyMatching(what as CFDictionary, &found) == errSecSuccess, let all = found as? [[CFString: Any]] else { return }
        for case let one as String in all.map({ $0[kSecAttrAccount] }) where one != person { SecItemDelete(Keychain.all(one) as CFDictionary) }
    }
}

/// One try to sign in: what the sheet opens, and what it comes back with (API.md, "Signing in from a native app").
struct SigningIn {
    static let scheme = "dev.alexhagemeister.kairoscope"
    let verifier: String
    let state: String

    init?() {
        guard let verifier = SigningIn.secret(), let state = SigningIn.secret() else { return nil }
        self.init(verifier: verifier, state: state)
    }
    init(verifier: String, state: String) { (self.verifier, self.state) = (verifier, state) }

    private static func secret() -> String? {
        var bytes = [UInt8](repeating: 0, count: 32)
        return SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess ? base64url(Data(bytes)) : nil
    }
    private static func base64url(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
    var challenge: String { SigningIn.base64url(Data(SHA256.hash(data: Data(verifier.utf8)))) }

    /// `test` is a made-up person, who stands in for Google under `next dev`.
    func address(at base: URL, as test: String? = nil) -> URL {
        var parts = URLComponents(url: base.appending(path: test == nil ? "api/auth/native/start" : "api/dev/login"), resolvingAgainstBaseURL: false)!
        parts.queryItems = (test.map { [URLQueryItem(name: "as", value: $0)] } ?? []) + [URLQueryItem(name: "challenge", value: challenge), URLQueryItem(name: "state", value: state)]
        return parts.url!
    }

    enum Back: Equatable {
        case code(String)
        case error(String)
        /// It is not the answer to this try.
        case notOurs
    }
    func read(_ address: URL) -> Back {
        let parts = URLComponents(url: address, resolvingAgainstBaseURL: false)
        let has = { (name: String) in parts?.queryItems?.first { $0.name == name }?.value }
        guard parts?.scheme == SigningIn.scheme, parts?.path == "/signed-in", has("state") == state else { return .notOurs }
        return if let code = has("code") { .code(code) } else { .error(has("error") ?? "not_finished") }
    }
}
