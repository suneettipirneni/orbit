import ExpoModulesCore
import UIKit

// Only the mounted review can receive keys. UIKit hands first responder
// to a text field or web input when the user starts editing.
final class ReviewKeysView: ExpoView {
    let onShortcut = EventDispatcher()
    var presentation = ""
    private var held = Set<UIKeyboardHIDUsage>()

    override var canBecomeFirstResponder: Bool { true }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil {
            becomeFirstResponder()
        } else {
            held.removeAll()
        }
    }

    private func shortcut(_ key: UIKey) -> String? {
        guard key.modifierFlags.isDisjoint(with: [.command, .control, .alternate, .shift]) else {
            return nil
        }
        switch key.keyCode {
        case .keyboardSpacebar, .keyboardReturnOrEnter, .keypadEnter: return "confirm"
        case .keyboard1, .keypad1: return "1"
        case .keyboard2, .keypad2: return "2"
        case .keyboard3, .keypad3: return "3"
        case .keyboard4, .keypad4: return "4"
        default: return nil
        }
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        var unhandled = presses
        for press in presses {
            guard let key = press.key, let action = shortcut(key) else { continue }
            unhandled.remove(press)
            // Holding Space to reveal must never grade the newly visible answer.
            guard held.insert(key.keyCode).inserted, !presentation.isEmpty else { continue }
            onShortcut(["key": action, "presentation": presentation])
        }
        if !unhandled.isEmpty { super.pressesBegan(unhandled, with: event) }
    }

    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        held.subtract(presses.compactMap { $0.key?.keyCode })
        super.pressesEnded(presses, with: event)
    }

    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        held.subtract(presses.compactMap { $0.key?.keyCode })
        super.pressesCancelled(presses, with: event)
    }
}
