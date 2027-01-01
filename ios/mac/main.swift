// Runs the line on a Mac without a window, and writes pictures of it. Build and use it with mac/check.sh.
// It draws with the very files of the app, so what is wrong here is wrong there.

import CoreGraphics
import Foundation
import ImageIO

let arguments = CommandLine.arguments
let (script, fonts, out) = (URL(fileURLWithPath: arguments[1]), URL(fileURLWithPath: arguments[2]), URL(fileURLWithPath: arguments[3]))
try checks(script: script, fonts: fonts, out: out)
