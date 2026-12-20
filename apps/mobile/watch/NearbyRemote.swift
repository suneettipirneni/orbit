import CoreBluetooth
import Observation

@MainActor @Observable
final class NearbyRemote: NSObject, @preconcurrency CBCentralManagerDelegate, @preconcurrency CBPeripheralDelegate {
    private var manager: CBCentralManager?
    private var peripheral: CBPeripheral?
    private var control: CBCharacteristic?
    private(set) var frame: RemoteFrame?
    private(set) var message = "Finding iPad…"
    private let service = CBUUID(string: RemoteFrame.service)
    private let characteristic = CBUUID(string: RemoteFrame.characteristic)

    func start() {
        stop()
        message = "Finding iPad…"
        manager = CBCentralManager(delegate: self, queue: .main)
    }

    func stop() {
        if manager?.state == .poweredOn {
            manager?.stopScan()
            if let peripheral { manager?.cancelPeripheralConnection(peripheral) }
        }
        manager?.delegate = nil
        peripheral?.delegate = nil
        manager = nil
        peripheral = nil
        frame = nil
        control = nil
    }

    func press(_ press: RemoteFrame) {
        guard frame?.accepts(press) == true, let control else { return }
        frame = RemoteFrame(id: press.id, action: .idle)
        peripheral?.writeValue(press.data, for: control, type: .withResponse)
    }

    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        guard central.state == .poweredOn else {
            frame = nil
            message = "Check Bluetooth access"
            return
        }
        central.scanForPeripherals(withServices: [service])
    }

    func centralManager(_ central: CBCentralManager, didDiscover device: CBPeripheral,
                        advertisementData: [String: Any], rssi RSSI: NSNumber) {
        guard peripheral == nil else { return }
        central.stopScan()
        peripheral = device
        message = "Connecting…"
        central.connect(device)
    }

    func centralManager(_ central: CBCentralManager, didConnect device: CBPeripheral) {
        device.delegate = self
        device.discoverServices([service])
    }

    func centralManager(_ central: CBCentralManager, didFailToConnect device: CBPeripheral, error: Error?) {
        disconnected()
    }

    func centralManager(_ central: CBCentralManager, didDisconnectPeripheral device: CBPeripheral, error: Error?) {
        disconnected()
    }

    private func disconnected() {
        stop()
        message = "Not connected"
    }

    func peripheral(_ device: CBPeripheral, didModifyServices invalidated: [CBService]) {
        if invalidated.contains(where: { $0.uuid == service }) { disconnected() }
    }

    func peripheral(_ device: CBPeripheral, didDiscoverServices error: Error?) {
        guard let match = device.services?.first(where: { $0.uuid == service }) else { return disconnected() }
        device.discoverCharacteristics([characteristic], for: match)
    }

    func peripheral(_ device: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard let match = service.characteristics?.first(where: { $0.uuid == characteristic }) else {
            return disconnected()
        }
        control = match
        message = "Allow on iPad"
        device.setNotifyValue(true, for: match)
    }

    func peripheral(_ device: CBPeripheral, didUpdateNotificationStateFor item: CBCharacteristic, error: Error?) {
        if !item.isNotifying { disconnected() }
    }

    func peripheral(_ device: CBPeripheral, didWriteValueFor item: CBCharacteristic, error: Error?) {
        if error != nil { disconnected() }
    }

    func peripheral(_ device: CBPeripheral, didUpdateValueFor item: CBCharacteristic, error: Error?) {
        guard error == nil, let data = item.value, let next = RemoteFrame(data: data),
              [.question, .answer, .idle].contains(next.action) else { return disconnected() }
        frame = next
    }
}
