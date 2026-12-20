import CoreGraphics
import Foundation

// Only acknowledge the test's Return in Safari, without consuming the event.
let pid = pid_t(CommandLine.arguments[1])!
let mask = CGEventMask(1) << CGEventType.keyDown.rawValue
guard let tap = CGEvent.tapCreateForPid(
    pid: pid, place: .tailAppendEventTap, options: .listenOnly,
    eventsOfInterest: mask, callback: { _, type, event, _ in
        if type == .keyDown && event.getIntegerValueField(.keyboardEventKeycode) == 36 {
            print(event.flags.contains(.maskShift) ? "Shift+Return" : "Return")
            CFRunLoopStop(CFRunLoopGetCurrent())
        }
        return Unmanaged.passUnretained(event)
    }, userInfo: nil
) else {
    print("unavailable")
    exit(1)
}
let source = CFMachPortCreateRunLoopSource(nil, tap, 0)
CFRunLoopAddSource(CFRunLoopGetCurrent(), source, .commonModes)
print("ready")
fflush(stdout)
CFRunLoopRunInMode(.defaultMode, 5, false)
