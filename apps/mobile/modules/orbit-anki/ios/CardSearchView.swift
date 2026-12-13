import ExpoModulesCore
import UIKit

struct SearchValue: Record {
    @Field var revision = 0
    @Field var tokens: [String] = []
    @Field var labels: [String] = []
    @Field var text = ""
    @Field var prompt = "Search cards"
    @Field var submit = false
}

// UIKit owns the insertion point, marked text, token selection and deletion.
// Only apply a JS replacement if it acknowledges the most recent native edit.
final class CardSearchView: ExpoView, UISearchTextFieldDelegate {
    let onSearch = EventDispatcher()
    private let field = UISearchTextField()
    private var revision = 0
    private var updating = false

    required init(appContext: AppContext? = nil) {
        super.init(appContext: appContext)
        field.placeholder = "Search cards"
        field.accessibilityLabel = "Search cards"
        field.autocapitalizationType = .none
        field.autocorrectionType = .no
        field.smartQuotesType = .no
        field.smartDashesType = .no
        field.spellCheckingType = .no
        field.returnKeyType = .search
        field.clearButtonMode = .whileEditing
        field.allowsCopyingTokens = false
        field.delegate = self
        field.addTarget(self, action: #selector(changed), for: .editingChanged)
        addSubview(field)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        field.frame = bounds
    }

    private var values: [String] {
        field.tokens.compactMap { $0.representedObject as? String }
    }

    func apply(_ value: SearchValue) {
        guard value.revision == revision, value.labels.count == value.tokens.count else { return }
        updating = true
        field.placeholder = value.prompt
        field.accessibilityLabel = value.prompt
        if values != value.tokens {
            field.tokens = zip(value.tokens, value.labels).map { raw, title in
                let token = UISearchToken(icon: nil, text: title)
                token.representedObject = raw
                return token
            }
        }
        if field.text != value.text { field.text = value.text }
        updating = false
        if value.submit { field.resignFirstResponder() }
    }

    private func send(_ event: String) {
        guard !updating, field.markedTextRange == nil else { return }
        let selection = field.selectedTextRange ?? field.textualRange
        let start = field.offset(from: field.beginningOfDocument, to: selection.start)
        let end = field.offset(from: field.beginningOfDocument, to: selection.end)
        onSearch(["event": event, "revision": revision, "tokens": values,
                  "text": field.text ?? "", "start": start, "end": end])
    }

    @objc private func changed() {
        revision += 1
        send("change")
    }
    func textFieldDidBeginEditing(_ textField: UITextField) { send("focus") }
    func textFieldDidEndEditing(_ textField: UITextField) { send("blur") }
    func textFieldDidChangeSelection(_ textField: UITextField) {
        if field.isFirstResponder { send("selection") }
    }
    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        send("submit")
        field.resignFirstResponder()
        return false
    }
    func textFieldShouldClear(_ textField: UITextField) -> Bool {
        field.tokens = []
        field.text = ""
        changed()
        return false
    }
}
