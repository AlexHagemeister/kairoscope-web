// Runs the app's own files on a Mac, without a phone or a window: how things are kept, and how the line is drawn, of which it
// writes pictures. What is wrong here is wrong there. Build and use it with mac/check.sh.

import CoreGraphics
import Foundation
import ImageIO

setbuf(stdout, nil)
// As the app's main thread has it, or the times are those of whatever else the Mac does.
pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0)
let arguments = CommandLine.arguments
let (script, fonts, out) = (URL(fileURLWithPath: arguments[1]), URL(fileURLWithPath: arguments[2]), URL(fileURLWithPath: arguments[3]))
// The drawing alone, or only how long it takes, while one works on that: DRAWS=1 or DRAWS=pace mac/check.sh <folder>
let draws = ProcessInfo.processInfo.environment["DRAWS"]
if draws == nil {
    try await keepingChecks()
    try await accountChecks()
    try await mergingChecks()
    try await sendingChecks()
    try await batchChecks()
    try await bringingChecks()
    if let base = ProcessInfo.processInfo.environment["KAIROSCOPE_TRY"].flatMap(URL.init(string:)) { try await liveChecks(at: base) }
    questionChecks(fonts)
    try backupChecks()
    try licenseChecks(fonts)
}
if draws != "pace" { lightChecks(out) }
if draws == "pace" { try pace(script: script, fonts: fonts, out: out) } else { try checks(script: script, fonts: fonts, out: out) }
