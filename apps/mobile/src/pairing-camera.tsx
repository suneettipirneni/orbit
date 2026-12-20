import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef } from "react";
import { Linking, Text } from "react-native";
import Svg, { Path } from "react-native-svg";
import qrcode from "qrcode-generator";
import { drawCode, scanInvitation, type Invitation } from "@orbit/study-sync/pairing";
import { Button, s } from "./ui";

interface PrivateCodeProps {
  /** Current value presented by the control. */
  value: string;
}

export function PrivateCode({ value }: PrivateCodeProps) {
  const qr = qrcode(0, "M");
  qr.addData(value, "Byte");
  qr.make();
  const { viewBox, path } = drawCode(qr);
  return (
    <Svg
      width="100%"
      height={300}
      viewBox={viewBox}
      style={{ backgroundColor: "white", aspectRatio: 1 }}
    >
      <Path d={path} fill="black" />
    </Svg>
  );
}

interface PairingCameraProps {
  /** Reports the result of scanning a pairing code. */
  found: (invite: Invitation | null) => void;
}

export function PairingCamera({ found }: PairingCameraProps) {
  const [permission, request] = useCameraPermissions();
  const read = useRef(false);
  if (!permission) return null;
  if (!permission.granted)
    return (
      <>
        <Text style={s.body}>Orbit needs camera access to scan the code on your other device.</Text>
        <Button
          label={permission.canAskAgain ? "Allow camera" : "Open Settings"}
          press={() => void (permission.canAskAgain ? request() : Linking.openSettings())}
        />
      </>
    );
  return (
    <CameraView
      style={{ aspectRatio: 1, borderRadius: 18, overflow: "hidden" }}
      facing="back"
      barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
      onBarcodeScanned={({ data }) => {
        // Several camera frames can arrive before React unmounts the view.
        if (read.current) return;
        read.current = true;
        try {
          found(scanInvitation(data));
        } catch {
          found(null);
        }
      }}
    />
  );
}
