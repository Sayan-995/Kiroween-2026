import { useEffect, useRef, useState, useCallback } from "react";
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import type { AirCursorState, HandPose, Landmark } from "./air-math.js";
import {
  HAND_CONNECTIONS,
  LANDMARK_INDEX,
  CursorStabilizer,
  PoseFilter,
  classifyPose,
  getCursorPoint,
  mapLandmarkToScreen,
} from "./air-math.js";
import { AirPointerDispatcher } from "./air-dispatcher.js";

export type AirTrackingStatus =
  | "off"
  | "loading_model"
  | "requesting_camera"
  | "ready"
  | "tracking"
  | "error";

export interface UseAirTrackingResult {
  readonly status: AirTrackingStatus;
  readonly error: string | null;
  readonly cursor: AirCursorState;
  readonly videoRef: React.RefObject<HTMLVideoElement | null>;
  readonly canvasRef: React.RefObject<HTMLCanvasElement | null>;
  readonly isMutedPreview: boolean;
  readonly toggleMutePreview: () => void;
  readonly stream: MediaStream | null;
}

// Local self-hosted paths (with fallback to CDN for robustness)
const LOCAL_WASM_PATH = "/wasm";
const CDN_WASM_PATH =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm";
const LOCAL_MODEL_PATH = "/models/hand_landmarker.task";
const CDN_MODEL_PATH =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

// Cap ML inference to ~30 FPS (33ms) to save CPU/GPU and keep laptop thermals cool
const INFERENCE_INTERVAL_MS = 33;

const INITIAL_CURSOR_STATE: AirCursorState = {
  x: typeof window !== "undefined" ? window.innerWidth / 2 : 500,
  y: typeof window !== "undefined" ? window.innerHeight / 2 : 300,
  pose: "hover",
  isPressed: false,
  pinchDistance: 1.0,
  middleExtension: 0,
  dwellProgress: 0,
  isHandDetected: false,
  landmarks: null,
};

const POSE_COLORS: Readonly<Record<HandPose, string>> = {
  hover: "#93c5fd", // Light blue
  point: "#3b82f6", // Blue — armed to click
  click: "#f59e0b", // Amber — click
  pinch: "#f43f5e", // Rose — press
  pan: "#06b6d4", // Cyan
  pause: "#94a3b8", // Slate
};

export function useAirTracking(enabled: boolean): UseAirTrackingResult {
  const [status, setStatus] = useState<AirTrackingStatus>("off");
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<AirCursorState>(INITIAL_CURSOR_STATE);
  const [isMutedPreview, setIsMutedPreview] = useState(false);
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationFrameId = useRef<number | null>(null);
  const lastInferenceTime = useRef<number>(0);
  const lastTimestampMs = useRef<number>(0);

  const dispatcherRef = useRef<AirPointerDispatcher>(new AirPointerDispatcher());

  // Cursor position & pose state refs
  const stabilizerRef = useRef<CursorStabilizer>(new CursorStabilizer());
  const poseFilterRef = useRef<PoseFilter>(new PoseFilter());
  const rawPoseRef = useRef<HandPose>("hover");
  const cursorPosRef = useRef<{ x: number; y: number } | null>(null);

  const toggleMutePreview = useCallback(() => {
    setIsMutedPreview((prev) => !prev);
  }, []);

  // Draw hand landmarks & connections onto the PIP preview canvas
  const renderPreview = useCallback(
    (landmarks: readonly Landmark[], pose: HandPose) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Draw skeleton lines
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = POSE_COLORS[pose];
      ctx.beginPath();
      for (const [from, to] of HAND_CONNECTIONS) {
        const p1 = landmarks[from];
        const p2 = landmarks[to];
        if (p1 && p2) {
          ctx.moveTo(p1.x * w, p1.y * h);
          ctx.lineTo(p2.x * w, p2.y * h);
        }
      }
      ctx.stroke();

      // Draw joint dots
      for (let i = 0; i < landmarks.length; i++) {
        const p = landmarks[i]!;
        // The two pinching tips are drawn larger, as they are what presses.
        const isTip = i === LANDMARK_INDEX.INDEX_TIP || i === LANDMARK_INDEX.THUMB_TIP;
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, isTip ? 5 : 3, 0, 2 * Math.PI);
        ctx.fillStyle = isTip ? POSE_COLORS[pose] : "rgba(255, 255, 255, 0.9)";
        ctx.fill();
      }
    },
    [],
  );

  useEffect(() => {
    if (!enabled) {
      setStatus("off");
      setError(null);
      dispatcherRef.current.reset();

      if (animationFrameId.current !== null) {
        cancelAnimationFrame(animationFrameId.current);
        animationFrameId.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (landmarkerRef.current) {
        try {
          landmarkerRef.current.close();
        } catch {
          // Already closed; nothing to release.
        }
        landmarkerRef.current = null;
      }
      stabilizerRef.current.reset();
      poseFilterRef.current.reset();
      rawPoseRef.current = "hover";
      cursorPosRef.current = null;
      setCursor(INITIAL_CURSOR_STATE);
      return;
    }

    let isMounted = true;

    async function initializeTracking() {
      try {
        setError(null);
        setStatus("loading_model");

        // 1. Load MediaPipe HandLandmarker model with multi-tier fallback (Local/CDN, GPU/CPU)
        if (!landmarkerRef.current) {
          let vision;
          try {
            vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_PATH);
          } catch (localWasmErr) {
            console.warn("Local WASM failed, falling back to CDN:", localWasmErr);
            vision = await FilesetResolver.forVisionTasks(CDN_WASM_PATH);
          }
          if (!isMounted) return;

          const tryCreate = async (modelPath: string, delegate: "GPU" | "CPU") => {
            return HandLandmarker.createFromOptions(vision, {
              baseOptions: {
                modelAssetPath: modelPath,
                delegate,
              },
              runningMode: "VIDEO",
              numHands: 1,
              minHandDetectionConfidence: 0.35,
              minHandPresenceConfidence: 0.35,
              minTrackingConfidence: 0.35,
            });
          };

          try {
            landmarkerRef.current = await tryCreate(LOCAL_MODEL_PATH, "GPU");
          } catch (gpuErr1) {
            console.warn("Local GPU load failed, trying CPU:", gpuErr1);
            try {
              landmarkerRef.current = await tryCreate(LOCAL_MODEL_PATH, "CPU");
            } catch (cpuErr1) {
              console.warn("Local model load failed, trying CDN GPU:", cpuErr1);
              try {
                landmarkerRef.current = await tryCreate(CDN_MODEL_PATH, "GPU");
              } catch (gpuErr2) {
                console.warn("CDN GPU load failed, trying CDN CPU:", gpuErr2);
                landmarkerRef.current = await tryCreate(CDN_MODEL_PATH, "CPU");
              }
            }
          }
        }

        if (!isMounted) return;
        setStatus("requesting_camera");

        // 2. Request webcam stream
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
            facingMode: "user",
          },
          audio: false,
        });

        if (!isMounted) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        setMediaStream(stream);
        const video = videoRef.current;
        if (!video) throw new Error("Video element is not available");

        video.srcObject = stream;
        video.autoplay = true;
        video.muted = true;
        video.playsInline = true;

        await video.play().catch((playErr) => {
          console.warn("Video play interrupted:", playErr);
        });

        // Ensure video has loaded and is decoding active frames
        if (video.videoWidth === 0 || video.readyState < 2) {
          await new Promise<void>((resolve) => {
            const onReady = () => {
              if (video.videoWidth > 0 && video.readyState >= 2) {
                video.removeEventListener("loadedmetadata", onReady);
                video.removeEventListener("loadeddata", onReady);
                video.removeEventListener("playing", onReady);
                resolve();
              }
            };
            video.addEventListener("loadedmetadata", onReady);
            video.addEventListener("loadeddata", onReady);
            video.addEventListener("playing", onReady);
            setTimeout(resolve, 1500);
          });
        }

        if (!isMounted) return;

        setStatus("ready");

        // Reset timestamps
        lastInferenceTime.current = 0;
        lastTimestampMs.current = performance.now();

        // 3. Inference loop via requestAnimationFrame (resilient to frame errors)
        const processFrame = () => {
          if (!isMounted) return;

          try {
            const now = performance.now();
            const videoEl = videoRef.current;
            const landmarker = landmarkerRef.current;

            if (
              videoEl &&
              landmarker &&
              videoEl.readyState >= 2 &&
              videoEl.videoWidth > 0 &&
              !videoEl.paused &&
              now - lastInferenceTime.current >= INFERENCE_INTERVAL_MS
            ) {
              const deltaMs =
                lastInferenceTime.current > 0
                  ? Math.min(100, Math.round(now - lastInferenceTime.current))
                  : 33;
              lastInferenceTime.current = now;

              // Strictly monotonically increasing timestamp for MediaPipe Tasks
              const timestampMs = Math.max(now, lastTimestampMs.current + 1);
              lastTimestampMs.current = timestampMs;

              const results = landmarker.detectForVideo(videoEl, timestampMs);

              if (results.landmarks && results.landmarks.length > 0) {
                const landmarks = results.landmarks[0]!;

                const raw = classifyPose(landmarks, rawPoseRef.current);
                rawPoseRef.current = raw.pose;
                const { pose, settling } = poseFilterRef.current.update(raw.pose);

                const { targetX, targetY } = mapLandmarkToScreen(getCursorPoint(landmarks), {
                  windowWidth: window.innerWidth,
                  windowHeight: window.innerHeight,
                  cameraAspect: videoEl.videoWidth / videoEl.videoHeight,
                });
                const smooth = stabilizerRef.current.filter(targetX, targetY, deltaMs / 1000);

                // While a pose change is being confirmed, and while paused, the cursor holds still.
                const point =
                  (settling || pose === "pause") && cursorPosRef.current ? cursorPosRef.current : smooth;
                cursorPosRef.current = point;

                dispatcherRef.current.update(point.x, point.y, pose, deltaMs);

                setCursor({
                  x: point.x,
                  y: point.y,
                  pose,
                  isPressed: dispatcherRef.current.isPressed,
                  pinchDistance: raw.pinchDistance,
                  middleExtension: raw.middleExtension,
                  dwellProgress: dispatcherRef.current.dwellProgress,
                  isHandDetected: true,
                  landmarks,
                });
                setStatus("tracking");

                renderPreview(landmarks, pose);
              } else if (dispatcherRef.current.lost(deltaMs)) {
                // The hand has been gone past the grace period: everything was released, start afresh.
                stabilizerRef.current.reset();
                poseFilterRef.current.reset();
                rawPoseRef.current = "hover";
                cursorPosRef.current = null;
                setCursor((prev) => ({
                  ...prev,
                  pose: "hover",
                  isPressed: false,
                  isHandDetected: false,
                  dwellProgress: 0,
                  landmarks: null,
                }));
                setStatus("ready");

                const canvas = canvasRef.current;
                if (canvas) {
                  const ctx = canvas.getContext("2d");
                  ctx?.clearRect(0, 0, canvas.width, canvas.height);
                }
              }
            }
          } catch (frameErr) {
            console.warn("Hand tracking frame error (recovering):", frameErr);
          }

          if (isMounted) {
            animationFrameId.current = requestAnimationFrame(processFrame);
          }
        };

        animationFrameId.current = requestAnimationFrame(processFrame);
      } catch (err: unknown) {
        if (!isMounted) return;
        const msg =
          err instanceof Error
            ? err.message
            : "Failed to initialize camera or AI model";
        console.error("Air tracking initialization failure:", err);
        setError(msg);
        setStatus("error");
      }
    }

    void initializeTracking();

    return () => {
      isMounted = false;
      if (animationFrameId.current !== null) {
        cancelAnimationFrame(animationFrameId.current);
        animationFrameId.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (landmarkerRef.current) {
        try {
          landmarkerRef.current.close();
        } catch {
          // Already closed; nothing to release.
        }
        landmarkerRef.current = null;
      }
      dispatcherRef.current.reset();
    };
  }, [enabled, renderPreview]);

  return {
    status,
    error,
    cursor,
    videoRef,
    canvasRef,
    isMutedPreview,
    toggleMutePreview,
    stream: mediaStream,
  };
}
