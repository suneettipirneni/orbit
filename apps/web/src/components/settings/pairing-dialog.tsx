import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@orbit/ui/components/ui/dialog";
import { Button } from "@orbit/ui/button";
import { drawCode, scanInvitation } from "@orbit/study-sync/pairing";
import qrcode from "qrcode-generator";
import jsQR from "jsqr";

interface CodeProps {
  /** Current value presented by the control. */
  value: string;
}

export function Code({ value }: CodeProps) {
  const qr = qrcode(0, "M");
  qr.addData(value, "Byte");
  qr.make();
  const { path, viewBox } = drawCode(qr);
  return (
    <svg
      role="img"
      aria-label="Private pairing code"
      className="mx-auto w-80 max-w-full bg-white"
      viewBox={viewBox}
      shapeRendering="crispEdges"
    >
      <path d={path} fill="black" />
    </svg>
  );
}

interface ScannerProps {
  /** Reports the result of scanning a pairing code. */
  found: (code: string) => void;
}

function usePairingCamera(found: ScannerProps["found"]) {
  const ref = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const report = useEffectEvent(found);
  useEffect(() => {
    const video = ref.current!;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    let stopped = false;
    let stream: MediaStream | undefined;
    let frame = 0;
    function stop() {
      stopped = true;
      stream?.getTracks().forEach((track) => track.stop());
      video.cancelVideoFrameCallback(frame);
    }
    function read() {
      if (stopped) return;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const result = jsQR(image.data, image.width, image.height, {
        inversionAttempts: "dontInvert",
      });
      if (result) {
        try {
          scanInvitation(result.data);
          stop();
          report(result.data);
          return;
        } catch {
          setError("Scan a code from Orbit Sync.");
        }
      }
      frame = video.requestVideoFrameCallback(read);
    }
    void navigator.mediaDevices
      .getUserMedia({ video: true })
      .then((camera) => {
        stream = camera;
        if (stopped) return stop();
        video.srcObject = camera;
        frame = video.requestVideoFrameCallback(read);
      })
      .catch(() => {
        if (!stopped) setError("Allow camera access in System Settings, then reopen the scanner.");
      });
    return stop;
  }, []);

  return { ref, error };
}

export function Scanner({ found }: ScannerProps) {
  const { ref, error } = usePairingCamera(found);
  return (
    <>
      <video ref={ref} muted autoPlay playsInline className="w-full rounded-xl" />
      {error && <p role="alert">{error}</p>}
    </>
  );
}

interface PairingDialogProps {
  /** Current value presented by the control. */
  value?: string;
  /** Dismisses the current surface. */
  close: () => void;
  /** Attempts to pair using the submitted code. */
  join: (code: string) => Promise<boolean>;
}

export function PairingDialog({ value, close, join }: PairingDialogProps) {
  const [code, found] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent>
        <DialogTitle>{value ? "Pair another device" : "Pair this Mac"}</DialogTitle>
        {value ? (
          <>
            <Code value={value} />
            <p>
              Scan in Orbit Sync on your other device. Keep this code private. Anyone with it can
              claim your collection once before it expires.
            </p>
          </>
        ) : code ? (
          <>
            <p>
              Open a separate synced copy from {new URL(scanInvitation(code).url).host}? Your
              current profile stays on this Mac.
            </p>
            <Button onClick={() => void join(code).then(close)}>Pair this Mac</Button>
          </>
        ) : (
          <Scanner found={found} />
        )}
      </DialogContent>
    </Dialog>
  );
}
