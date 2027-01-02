import Foundation
import SQLite3

/// SQLite, as much of it as the store needs. One connection, and one thing at a time: a lock lets any thread in.
final class Database: @unchecked Sendable {
    struct Problem: Error, CustomStringConvertible {
        let code: Int32
        let description: String
        /// The file is none of ours, or is damaged.
        var isUnreadable: Bool { [SQLITE_CORRUPT, SQLITE_NOTADB].contains(code & 0xFF) }
    }

    enum Value {
        case text(String), number(Double), whole(Int), null
        init(_ text: String?) { self = text.map(Value.text) ?? .null }
        init(_ whole: Int?) { self = whole.map(Value.whole) ?? .null }
    }

    /// One row of an answer. What is read out of it is only there until the next one.
    struct Row {
        fileprivate let statement: OpaquePointer
        func isNull(_ at: Int32) -> Bool { sqlite3_column_type(statement, at) == SQLITE_NULL }
        func text(_ at: Int32) -> String? { sqlite3_column_text(statement, at).map { String(cString: $0) } }
        func whole(_ at: Int32) -> Int? { isNull(at) ? nil : Int(sqlite3_column_int64(statement, at)) }
        func number(_ at: Int32) -> Double { sqlite3_column_double(statement, at) }
    }

    private var connection: OpaquePointer?
    private var prepared: [String: OpaquePointer] = [:]
    /// It can be taken again by whoever has it, so that one change can be made of others.
    private let lock = NSRecursiveLock()
    private var isChanging = false

    init(_ file: URL) throws {
        let code = sqlite3_open_v2(file.path, &connection, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX, nil)
        guard code == SQLITE_OK else {
            defer { sqlite3_close_v2(connection) }
            throw problem(code)
        }
        // Nobody else has this file, but for a moment the app may have it twice: iOS can take the screen away from an app that is not in
        // front, and give it a new one while the old one is still sending. Then the one waits for the other, and does not fail.
        sqlite3_busy_timeout(connection, 5000)
        do {
            try script("""
                PRAGMA journal_mode = WAL;
                PRAGMA synchronous = FULL;
                PRAGMA foreign_keys = ON;
                PRAGMA secure_delete = ON;
                """)
            // The first time that it is really read.
            try rows("SELECT count(*) FROM sqlite_master") { _ in }
        } catch {
            close()
            throw error
        }
    }
    deinit { close() }
    private func close() {
        prepared.values.forEach { sqlite3_finalize($0) }
        prepared = [:]
        sqlite3_close_v2(connection)
        connection = nil
    }
    private func problem(_ code: Int32) -> Problem { Problem(code: code, description: "SQLite \(code): \(String(cString: sqlite3_errmsg(connection)))") }

    /// All of it happens, or none of it: when it throws, and also when the app is gone in the middle.
    func change<T>(_ does: () throws -> T) throws -> T {
        try lock.withLock {
            guard !isChanging else { return try does() }
            try script("BEGIN IMMEDIATE")
            isChanging = true
            defer { isChanging = false }
            do {
                let result = try does()
                try script("COMMIT")
                return result
            } catch {
                try? script("ROLLBACK")
                throw error
            }
        }
    }

    /// A part of a change that may fail by itself: then nothing of it happens, and the rest of the change goes on.
    func part<T>(_ does: () throws -> T) throws -> T {
        try lock.withLock {
            try script("SAVEPOINT part")
            do {
                let result = try does()
                try script("RELEASE part")
                return result
            } catch {
                try script("ROLLBACK TO part; RELEASE part")
                throw error
            }
        }
    }

    func run(_ sql: String, _ values: Value...) throws { try step(sql, values) { _ in } }
    @discardableResult
    func rows<T>(_ sql: String, _ values: Value..., each: (Row) throws -> T) throws -> [T] {
        var all: [T] = []
        try step(sql, values) { all.append(try each($0)) }
        return all
    }
    /// How many rows were ever written, for telling whether anything was.
    func changes() throws -> Int { lock.withLock { Int(sqlite3_total_changes64(connection)) } }
    /// Several statements, with nothing to fill in.
    func script(_ sql: String) throws {
        try lock.withLock {
            let code = sqlite3_exec(connection, sql, nil, nil, nil)
            if code != SQLITE_OK { throw problem(code) }
        }
    }

    private func step(_ sql: String, _ values: [Value], _ each: (Row) throws -> Void) throws {
        try lock.withLock {
            let statement = try statement(sql)
            defer {
                sqlite3_reset(statement)
                sqlite3_clear_bindings(statement)
            }
            for (i, value) in values.enumerated() {
                let at = Int32(i + 1)
                let code = switch value {
                // SQLITE_TRANSIENT: it makes a copy of its own.
                case .text(let text): sqlite3_bind_text(statement, at, text, -1, unsafeBitCast(-1, to: sqlite3_destructor_type.self))
                case .number(let number): sqlite3_bind_double(statement, at, number)
                case .whole(let whole): sqlite3_bind_int64(statement, at, Int64(whole))
                case .null: sqlite3_bind_null(statement, at)
                }
                if code != SQLITE_OK { throw problem(code) }
            }
            while true {
                switch sqlite3_step(statement) {
                case SQLITE_ROW: try each(Row(statement: statement))
                case SQLITE_DONE: return
                case let code: throw problem(code)
                }
            }
        }
    }
    private func statement(_ sql: String) throws -> OpaquePointer {
        if let known = prepared[sql] { return known }
        var statement: OpaquePointer?
        let code = sqlite3_prepare_v3(connection, sql, -1, UInt32(SQLITE_PREPARE_PERSISTENT), &statement, nil)
        guard code == SQLITE_OK, let statement else { throw problem(code) }
        prepared[sql] = statement
        return statement
    }
}
