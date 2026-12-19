#if os(iOS)
import CoreBluetooth

// iPad has no paired WCSession. Advertise only during an explicitly enabled
// review, require an encrypted subscription, then ask before accepting input.
@MainActor
final class NearbyRemoteHost: NSObject, @preconcurrency CBPeripheralManagerDelegate {
    private var manager: CBPeripheralManager?
    private var subscriber: CBCentral?
    private var approved = false
    private var frame: RemoteFrame?
    private var characteristic: CBMutableCharacteristic?
    var prompt: ((String) -> Void)?
    var pressed: ((RemoteFrame) -> Void)?

    func update(_ state: RemoteFrame?) {
        frame = state
        guard state != nil else {
            manager?.stopAdvertising()
            manager?.removeAllServices()
            manager?.delegate = nil
            manager = nil
            subscriber = nil
            characteristic = nil
            approved = false
            return
        }
        if manager == nil { manager = CBPeripheralManager(delegate: self, queue: .main) }
        publish()
    }

    func peripheralManagerDidUpdateState(_ peripheral: CBPeripheralManager) {
        guard peripheral.state == .poweredOn else {
            subscriber = nil
            approved = false
            if peripheral.state != .resetting && peripheral.state != .unknown { prompt?("") }
            return
        }
        let service = CBMutableService(type: CBUUID(string: RemoteFrame.service), primary: true)
        let control = CBMutableCharacteristic(type: CBUUID(string: RemoteFrame.characteristic),
            properties: [.notify, .notifyEncryptionRequired, .write], value: nil,
            permissions: [.writeable, .writeEncryptionRequired])
        characteristic = control
        service.characteristics = [control]
        peripheral.add(service)
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, didAdd service: CBService, error: Error?) {
        guard error == nil else { prompt?(""); return }
        peripheral.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [service.uuid]])
    }

    func peripheralManagerDidStartAdvertising(_ peripheral: CBPeripheralManager, error: Error?) {
        if error != nil { prompt?("") }
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, central: CBCentral,
                           didSubscribeTo characteristic: CBCharacteristic) {
        guard subscriber == nil else { return }
        subscriber = central
        prompt?(central.identifier.uuidString)
    }

    func approve(_ id: String) {
        guard subscriber?.identifier.uuidString == id else { return }
        approved = true
        manager?.stopAdvertising()
        publish()
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, central: CBCentral,
                           didUnsubscribeFrom characteristic: CBCharacteristic) {
        guard subscriber == central else { return }
        approved = false
        subscriber = nil
        if !peripheral.isAdvertising {
            peripheral.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [CBUUID(string: RemoteFrame.service)]])
        }
    }

    private func publish() {
        guard approved, let subscriber, let characteristic, let frame else { return }
        manager?.updateValue(frame.data, for: characteristic, onSubscribedCentrals: [subscriber])
    }

    func peripheralManagerIsReady(toUpdateSubscribers peripheral: CBPeripheralManager) { publish() }

    func peripheralManager(_ peripheral: CBPeripheralManager, didReceiveWrite requests: [CBATTRequest]) {
        guard let request = requests.first else { return }
        guard requests.count == 1, request.offset == 0, approved, request.central == subscriber,
              request.characteristic.uuid == characteristic?.uuid,
              let data = request.value, let press = RemoteFrame(data: data), frame?.accepts(press) == true
        else {
            peripheral.respond(to: request, withResult: .requestNotSupported)
            return
        }
        frame = RemoteFrame(id: press.id, action: .idle)
        peripheral.respond(to: request, withResult: .success)
        pressed?(press)
    }
}
#endif
