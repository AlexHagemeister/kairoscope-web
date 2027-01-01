import CoreGraphics

/// The words of the one question before anything goes to the account, and how they are laid out (Screen/Asking.swift). Both answers are
/// on the screen on every phone: with only "yes" in sight it would be no question.
struct Question {
    static let asks = "Keep what you catch here in your account too?"
    /// True as it stands: what goes is what Keeping/Ours.swift sends.
    static let what = "Your words and dates go to Kairoscope, with a small copy of each photo. The photos themselves stay in your library."
    /// The same, while nothing goes.
    static let would = "Your words and dates would go to Kairoscope, with a small copy of each photo. The photos themselves stay in your library."
    static let answers = [("yes", true), ("no, only here", false)]

    /// A face's size, and the height of a line of it.
    typealias Face = (size: CGFloat, line: CGFloat)
    let asks: Face, what: Face
    let top: CGFloat, gap: CGFloat
    /// How high an answer is, and how far the next one is from it.
    let answer: CGFloat, between: CGFloat

    /// As it is meant to be, and for the lowest phones.
    static let all = [Question(asks: (24, 29), what: (19, 26), top: 20, gap: 12, answer: 48, between: 4),
                      Question(asks: (21, 25), what: (17, 21), top: 6, gap: 6, answer: 44, between: 0)]
    static func width(in screen: CGFloat) -> CGFloat { min(screen - 64, 420) }
    /// `lines` says how many lines a text takes at that size.
    func height(_ lines: (_ text: String, _ size: CGFloat, _ weight: Int) -> Int) -> CGFloat {
        let words = CGFloat(lines(Question.asks, asks.size, 600)) * asks.line + gap + CGFloat(lines(Question.what, what.size, 500)) * what.line + gap
        return top + words + CGFloat(Question.answers.count) * (answer + between) - between
    }
    /// The first that fits into that much room.
    static func fitting(_ room: CGFloat, _ lines: (_ text: String, _ size: CGFloat, _ weight: Int) -> Int) -> Question { all.first { $0.height(lines) <= room } ?? all.last! }
}
