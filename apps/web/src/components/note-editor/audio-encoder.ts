const encoders = [
  ["audio/mp4;codecs=mp4a.40.2", "m4a"],
  ["audio/ogg;codecs=opus", "ogg"],
  ["audio/webm;codecs=opus", "weba"],
  ["audio/mp4", "m4a"],
] as const;

export function startAudioEncoder(stream: MediaStream) {
  for (const [mimeType, extension] of encoders) {
    if (!MediaRecorder.isTypeSupported(mimeType)) continue;
    try {
      const recorder = new MediaRecorder(stream, { mimeType });
      recorder.start(1000);
      return { recorder, extension };
    } catch (error) {
      // Some runtimes advertise the container without an installed encoder.
      if (!(error instanceof DOMException && error.name === "NotSupportedError")) throw error;
    }
  }
  throw new Error("This device could not start an audio encoder. Attach a recording instead.");
}
