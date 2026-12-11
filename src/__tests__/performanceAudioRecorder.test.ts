import { afterEach, describe, expect, it } from "vitest";
import { audioExtensionFor, createPerformanceAudioRecorder } from "../performanceAudioRecorder";

describe("audioExtensionFor", () => {
  it("maps mime types to sensible file extensions", () => {
    expect(audioExtensionFor("audio/webm;codecs=opus")).toBe("webm");
    expect(audioExtensionFor("audio/ogg;codecs=opus")).toBe("ogg");
    expect(audioExtensionFor("audio/mp4")).toBe("m4a");
    expect(audioExtensionFor("")).toBe("webm");
  });
});

describe("createPerformanceAudioRecorder without MediaRecorder (node env)", () => {
  afterEach(() => {
    delete (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
    delete (globalThis as { MediaStream?: unknown }).MediaStream;
  });

  // Minimal browser-API stubs so the recorder can be driven end-to-end in node:
  // instances are captured so a test can simulate dataavailable/error/inactive.
  function stubRecorderApi() {
    const instances: {
      state: string;
      ondataavailable: ((event: { data: Blob }) => void) | null;
      onstop: (() => void) | null;
      mimeType: string;
      stop: () => void;
    }[] = [];
    (globalThis as { MediaStream?: unknown }).MediaStream = class {
      constructor(public tracks: unknown[]) {}
    };
    (globalThis as { MediaRecorder?: unknown }).MediaRecorder = class {
      static isTypeSupported() { return false; }
      state = "recording";
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      mimeType = "";
      constructor() { instances.push(this as (typeof instances)[number]); }
      start() {}
      stop() {
        this.state = "inactive";
        this.onstop?.();
      }
    };
    return instances;
  }

  function liveStream() {
    return { getAudioTracks: () => [{ readyState: "live" }] } as unknown as MediaStream;
  }

  it("start() returns false and stays idle when MediaRecorder is unavailable", () => {
    const rec = createPerformanceAudioRecorder();
    const fakeStream = { getAudioTracks: () => [{ readyState: "live" }] } as unknown as MediaStream;
    expect(rec.start(fakeStream, 0)).toBe(false);
    expect(rec.isRecording()).toBe(false);
  });

  it("stop() resolves null when nothing was recorded", async () => {
    const rec = createPerformanceAudioRecorder();
    await expect(rec.stop(0)).resolves.toBeNull();
  });

  it("start() returns false for a stream with no audio tracks", () => {
    // Stub a minimal MediaRecorder so we get past the availability check to the track check.
    (globalThis as { MediaRecorder?: unknown }).MediaRecorder = class {
      static isTypeSupported() { return false; }
    };
    const rec = createPerformanceAudioRecorder();
    const noAudio = { getAudioTracks: () => [] } as unknown as MediaStream;
    expect(rec.start(noAudio, 0)).toBe(false);
  });

  it("keeps chunks collected before the recorder died instead of discarding the take", async () => {
    const instances = stubRecorderApi();
    const rec = createPerformanceAudioRecorder();
    expect(rec.start(liveStream(), 0)).toBe(true);
    const instance = instances[0];
    instance.ondataavailable?.({ data: new Blob(["audio-data"], { type: "audio/webm" }) });
    // E.g. the input device was lost mid-take: per spec the recorder errors and goes
    // inactive without firing onstop.
    instance.state = "inactive";

    const recording = await rec.stop(250);

    expect(recording).not.toBeNull();
    expect(recording?.durationMs).toBe(250);
    expect(await recording?.blob.text()).toBe("audio-data");
    expect(rec.isRecording()).toBe(false);
  });

  it("refuses a second start while recording so stale chunks cannot mix into a new take", async () => {
    const instances = stubRecorderApi();
    const rec = createPerformanceAudioRecorder();
    expect(rec.start(liveStream(), 0)).toBe(true);
    instances[0].ondataavailable?.({ data: new Blob(["first-take"], { type: "audio/webm" }) });

    expect(rec.start(liveStream(), 5)).toBe(false);
    expect(instances).toHaveLength(1);

    const recording = await rec.stop(10);
    expect(await recording?.blob.text()).toBe("first-take");
  });
});
