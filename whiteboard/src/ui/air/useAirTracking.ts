import { useEffect, useRef, useState, useCallback } from "react";
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import type { AirCursorState, Landmark, AirGesture } from "./air-math.js";
import {
  HAND_CONNECTIONS,
  LANDMARK_INDEX,
  CursorStabilizer,
  calculateIndexMiddleDistance,
  calculateNormalizedPinch,
  evaluatePinchHysteresis,
  getExtendedFingers,
  getStableCursorPoint,
  isFistGesture,
  isFourFingersGesture,
  isOpenPalmGesture,
  isPointingGesture,
  isRockSignGesture,
  isThreeFingersGesture,
  isTwoFingersGesture,
  isThumbsUpGesture,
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

export interface UseAirTrackingOptions {
  readonly onCycleColor?: (() => void) | undefined;
  readonly onClearCanvas?: (() => void) | undefined;
}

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
  targetX: typeof window !== "undefined" ? window.innerWidth / 2 : 500,
  targetY: typeof window !== "undefined" ? window.innerHeight / 2 : 300,
  isPointing: false,
  isPinched: false,
  isTwoFingers: false,
  isThreeFingers: false,
  isFourFingers: false,
  isDragging: false,
  isOpenPalm: false,
  isFist: false,
  isRockSign: false,
  isThumbsUp: false,
  pinchDistance: 1.0,
  indexMiddleDistance: 1.0,
  dwellProgress: 0,
  activeGesture: "idle",
  isHandDetected: false,
  landmarks: null,
};

export function useAirTracking(
  enabled: boolean,
  options?: UseAirTrackingOptions,
): UseAirTrackingResult {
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

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const dispatcherRef = useRef<AirPointerDispatcher>(
    new AirPointerDispatcher({
      onCycleColor: () => optionsRef.current?.onCycleColor?.(),
      onClearCanvas: () => optionsRef.current?.onClearCanvas?.(),
    }),
  );

  // Cursor position & gesture state refs
  const stabilizerRef = useRef<CursorStabilizer>(new CursorStabilizer(3.5));
  const isPinchedRef = useRef<boolean>(false);

  const toggleMutePreview = useCallback(() => {
    setIsMutedPreview((prev) => !prev);
  }, []);

  // Draw hand landmarks & connections onto the PIP preview canvas
  const renderPreview = useCallback(
    (
      landmarks: readonly Landmark[],
      isPointing: boolean,
      isPinched: boolean,
      isTwoFingers: boolean,
      isThreeFingers: boolean,
      isFourFingers: boolean,
      isOpenPalm: boolean,
      isThumbsUp: boolean,
      isRockSign: boolean,
    ) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Draw skeleton lines
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = isPointing
        ? "#f59e0b" // Amber — click
        : isPinched
          ? "#f43f5e" // Rose — pinch
          : isThreeFingers
            ? "#8b5cf6" // Purple — drag
            : isFourFingers
              ? "#94a3b8" // Slate — free movement (no action)
              : isTwoFingers
                ? "#93c5fd" // Light blue — hover
                : isRockSign
                  ? "#ef4444" // Red — clear
                  : isOpenPalm
                    ? "#06b6d4" // Cyan — pan
                    : isThumbsUp
                      ? "#10b981" // Green — undo
                      : "rgba(255, 255, 255, 0.75)";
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
        const isTip =
          i === LANDMARK_INDEX.INDEX_TIP ||
          i === LANDMARK_INDEX.THUMB_TIP ||
          i === LANDMARK_INDEX.MIDDLE_TIP;
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, isTip ? 5 : 3, 0, 2 * Math.PI);
        if (isTip) {
          ctx.fillStyle = isPointing
            ? "#f59e0b"
            : isThreeFingers
              ? "#a855f7"
              : isRockSign
                ? "#ef4444"
                : "#3b82f6";
        } else {
          ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
        }
        ctx.fill();
      }

      // Highlight Index Tip when pointing (click)
      const indexTip = landmarks[LANDMARK_INDEX.INDEX_TIP];
      if (indexTip && isPointing) {
        ctx.beginPath();
        ctx.arc(indexTip.x * w, indexTip.y * h, 8, 0, 2 * Math.PI);
        ctx.fillStyle = "rgba(245, 158, 11, 0.6)";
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
        } catch {}
        landmarkerRef.current = null;
      }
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

                // Extract finger extension states
                const fingers = getExtendedFingers(landmarks);
                const isPointing = isPointingGesture(fingers);
                const isTwoFingers = isTwoFingersGesture(fingers);
                const isThreeFingers = isThreeFingersGesture(fingers);
                const isFourFingers = isFourFingersGesture(fingers);
                const isOpenPalm = isOpenPalmGesture(fingers);
                const isFist = isFistGesture(fingers);
                const isRockSign = isRockSignGesture(fingers);
                const isThumbsUp = isThumbsUpGesture(fingers, landmarks);

                // Pinch Gesture: Index + Thumb (kept for legacy / UI tap compatibility)
                const { distance: pinchDistance } = calculateNormalizedPinch(landmarks);
                const isPinched = evaluatePinchHysteresis(
                  pinchDistance,
                  isPinchedRef.current,
                );
                isPinchedRef.current = isPinched;

                // Index-to-middle distance (still tracked for state reporting)
                const indexMiddleDist = calculateIndexMiddleDistance(landmarks);

                // Stable tracking position (blended index tip + DIP to avoid press twitching)
                const stablePoint = getStableCursorPoint(landmarks);
                const { targetX, targetY } = mapLandmarkToScreen(stablePoint, {
                  windowWidth: window.innerWidth,
                  windowHeight: window.innerHeight,
                });

                // Smooth coordinates with 1-Euro Filter and pinch-anchor freeze
                const { x: smoothX, y: smoothY } = stabilizerRef.current.filter(
                  targetX,
                  targetY,
                  deltaMs / 1000,
                  isPointing || isPinched,
                );

                // Dispatch synthetic events with new gesture mapping
                dispatcherRef.current.update(
                  smoothX,
                  smoothY,
                  isPinched,
                  isThreeFingers,
                  isOpenPalm,
                  isThumbsUp,
                  isFist,
                  deltaMs,
                  isPointing,
                  isRockSign,
                  isTwoFingers,
                  isFourFingers,
                );

                const dwellProgress = dispatcherRef.current.dwellProgress;
                const activeGesture: AirGesture = isPointing
                  ? "point"
                  : isPinched
                    ? "pinch"
                    : isThreeFingers
                      ? "three_fingers"
                      : isFourFingers
                        ? "four_fingers"
                        : isTwoFingers
                          ? "two_fingers"
                          : isRockSign
                            ? "rock"
                            : isOpenPalm
                              ? "pan"
                              : isThumbsUp
                                ? "thumbs_up"
                                : isFist
                                  ? "fist"
                                  : dwellProgress > 0.05
                                    ? "dwell"
                                    : "hover";

                // Update state
                setCursor({
                  x: smoothX,
                  y: smoothY,
                  targetX,
                  targetY,
                  isPointing,
                  isPinched,
                  isTwoFingers,
                  isThreeFingers,
                  isFourFingers,
                  isDragging: dispatcherRef.current.isDragging,
                  isOpenPalm,
                  isFist,
                  isRockSign,
                  isThumbsUp,
                  pinchDistance,
                  indexMiddleDistance: indexMiddleDist,
                  dwellProgress,
                  activeGesture,
                  isHandDetected: true,
                  landmarks,
                });
                setStatus("tracking");

                // Render PIP preview
                renderPreview(
                  landmarks,
                  isPointing,
                  isPinched,
                  isTwoFingers,
                  isThreeFingers,
                  isFourFingers,
                  isOpenPalm,
                  isThumbsUp,
                  isRockSign,
                );
              } else {
                // No hand detected in frame
                dispatcherRef.current.reset();
                stabilizerRef.current.reset();
                isPinchedRef.current = false;
                setCursor((prev) => ({
                  ...prev,
                  isHandDetected: false,
                  isPointing: false,
                  isPinched: false,
                  isTwoFingers: false,
                  isThreeFingers: false,
                  isFourFingers: false,
                  isDragging: false,
                  isOpenPalm: false,
                  isFist: false,
                  isRockSign: false,
                  isThumbsUp: false,
                  dwellProgress: 0,
                  activeGesture: "idle",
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
        } catch {}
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
