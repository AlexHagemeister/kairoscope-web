// Runs the app's own files on a Mac, without a phone or a window: how things are kept, and how the line is drawn, of which it
// writes pictures. What is wrong here is wrong there. Build and use it with mac/check.sh.

import CoreGraphics
import Foundation
import ImageIO

setbuf(stdout, nil)
let arguments = CommandLine.arguments
let (script, fonts, out) = (URL(fileURLWithPath: arguments[1]), URL(fileURLWithPath: arguments[2]), URL(fileURLWithPath: arguments[3]))
// The drawing alone, while one works on that: DRAWS=1 mac/check.sh <folder>
if ProcessInfo.processInfo.environment["DRAWS"] == nil {
    try await keepingChecks()
    try await accountChecks()
    try await mergingChecks()
    try await sendingChecks()
    if let base = ProcessInfo.processInfo.environment["KAIROSCOPE_TRY"].flatMap(URL.init(string:)) { try await liveChecks(at: base) }
    questionChecks(fonts)
    try backupChecks()
    try licenseChecks(fonts)
}
try checks(script: script, fonts: fonts, out: out)
