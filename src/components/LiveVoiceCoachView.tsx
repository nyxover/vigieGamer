import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  BookmarkPlus,
  Check,
  ExternalLink,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Phone,
  PhoneOff,
  Send,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { ChecklistItem, CopilotMode, SpoilerLevel } from "../types";

interface LiveVoiceCoachViewProps {
  activeGame: string;
  mode: CopilotMode;
  spoilerLevel: SpoilerLevel;
  checklistItems: ChecklistItem[];
  onSaveToNotes: (title: string, content: string) => void;
}

interface TranscriptItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
}

interface VoiceOption {
  id: string;
  label: string;
  style: string;
}

const VOICE_OPTIONS: VoiceOption[] = [
  { id: "Kore", label: "Kore", style: "Claire & posée" },
  { id: "Puck", label: "Puck", style: "Vive & dynamique" },
  { id: "Charon", label: "Charon", style: "Grave & calme" },
  { id: "Zephyr", label: "Zephyr", style: "Douce & fluide" },
];

type LiveStatus = "idle" | "connecting" | "live" | "error";

function formatClock(ts: number): string {
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(ts));
  } catch {
    return "";
  }
}

// Convert Float32 [-1, 1] mic samples to 16-bit LE PCM base64
function float32ToPcm16Base64(input: Float32Array): string {
  const pcm = new Int16Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const s = Math.max(-1, Math.min(1, input[i]));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(pcm.buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

// Decode base64 16-bit LE PCM chunk (24kHz) into Float32Array
function pcm16Base64ToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const float32 = new Float32Array(new ArrayBuffer(sampleCount * 4));
  for (let i = 0; i < sampleCount; i += 1) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

function isInsideIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function getMicVolumeLevel(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    sum += samples[i] * samples[i];
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * 6);
}

export default function LiveVoiceCoachView({
  activeGame,
  mode,
  spoilerLevel,
  checklistItems,
  onSaveToNotes,
}: LiveVoiceCoachViewProps) {
  const [liveStatus, setLiveStatus] = useState<LiveStatus>("idle");
  const [screenActive, setScreenActive] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [voice, setVoice] = useState("Kore");
  const [micLevel, setMicLevel] = useState(0);
  const [modelSpeaking, setModelSpeaking] = useState(false);
  const [framesSent, setFramesSent] = useState(0);
  const [textInput, setTextInput] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showOpenTabLink, setShowOpenTabLink] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptItem[]>([]);
  const [savedNotice, setSavedNotice] = useState(false);

  // Refs to avoid stale closures inside audio/interval callbacks
  const wsRef = useRef<WebSocket | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const videoTimerRef = useRef<number | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const micMutedRef = useRef(micMuted);
  const speakerMutedRef = useRef(speakerMuted);
  const volumeRef = useRef(volume);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const speakingTimerRef = useRef<number | null>(null);
  const liveStatusRef = useRef<LiveStatus>(liveStatus);

  useEffect(() => {
    micMutedRef.current = micMuted;
  }, [micMuted]);

  useEffect(() => {
    liveStatusRef.current = liveStatus;
  }, [liveStatus]);

  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
    if (outputGainRef.current) {
      outputGainRef.current.gain.value = speakerMuted ? 0 : volumeRef.current;
    }
  }, [speakerMuted]);

  useEffect(() => {
    volumeRef.current = volume;
    if (outputGainRef.current) {
      outputGainRef.current.gain.value = speakerMutedRef.current ? 0 : volume;
    }
  }, [volume]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcript]);

  // Live context update if game, mode, spoiler or checklist changes mid-session
  useEffect(() => {
    if (liveStatus !== "live" || wsRef.current?.readyState !== WebSocket.OPEN) {
      return;
    }
    const normalizedGame = activeGame.trim().toLowerCase();
    const completedSteps = checklistItems
      .filter(
        (i) =>
          i.done &&
          (!normalizedGame || i.game.trim().toLowerCase() === normalizedGame)
      )
      .map((i) => i.text);

    wsRef.current.send(
      JSON.stringify({
        type: "context",
        game: activeGame.trim(),
        mode,
        spoilerLevel,
        completedSteps,
      })
    );
  }, [activeGame, checklistItems, liveStatus, mode, spoilerLevel]);

  const stopQueuedAudio = useCallback(() => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // Already stopped
      }
    });
    activeSourcesRef.current.clear();
    if (outputAudioCtxRef.current) {
      nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
    }
    setModelSpeaking(false);
  }, []);

  const schedulePcmChunk = useCallback((base64: string) => {
    const ctx = outputAudioCtxRef.current;
    const gain = outputGainRef.current;
    if (!ctx || !gain) return;

    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    const float32 = pcm16Base64ToFloat32(base64);
    if (float32.length === 0) return;

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.02, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    setModelSpeaking(true);

    if (speakingTimerRef.current !== null) {
      window.clearTimeout(speakingTimerRef.current);
    }

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        speakingTimerRef.current = window.setTimeout(() => {
          setModelSpeaking(false);
        }, 120);
      }
    };
  }, []);

  const appendTranscript = useCallback(
    (role: "user" | "assistant", chunk: string) => {
      if (!chunk) return;
      setTranscript((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === role && Date.now() - last.timestamp < 5000) {
          return [
            ...prev.slice(0, -1),
            { ...last, text: `${last.text}${chunk}`, timestamp: Date.now() },
          ];
        }
        return [
          ...prev,
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role,
            text: chunk.trimStart(),
            timestamp: Date.now(),
          },
        ].slice(-40);
      });
    },
    []
  );

  const sendVideoFrame = useCallback(() => {
    const video = videoRef.current;
    const ws = wsRef.current;
    if (
      !video ||
      !screenStreamRef.current ||
      !ws ||
      ws.readyState !== WebSocket.OPEN ||
      liveStatusRef.current !== "live" ||
      video.videoWidth === 0
    ) {
      return;
    }

    const maxWidth = 960;
    const scale = Math.min(1, maxWidth / video.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx === -1) return;
    const base64 = dataUrl.slice(commaIdx + 1);
    ws.send(JSON.stringify({ type: "video", data: base64 }));
    setFramesSent((n) => n + 1);
  }, []);

  const stopScreenShare = useCallback(() => {
    if (videoTimerRef.current !== null) {
      window.clearInterval(videoTimerRef.current);
      videoTimerRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScreenActive(false);
    setFramesSent(0);
  }, []);

  const startScreenShare = useCallback(async (): Promise<boolean> => {
    setErrorMsg(null);
    setShowOpenTabLink(false);

    const inIframe = isInsideIframe();
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setErrorMsg(
        "Le partage d'écran n'est pas disponible dans cette fenêtre. Ouvre Vigie dans un nouvel onglet pour que je voie ton jeu en direct."
      );
      setShowOpenTabLink(inIframe);
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 4, max: 10 },
        },
        audio: false,
      });

      screenStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const [track] = stream.getVideoTracks();
      if (track) {
        track.addEventListener("ended", () => {
          stopScreenShare();
        });
      }

      setScreenActive(true);
      setFramesSent(0);

      // Stream JPEG frames at 1 FPS (max rate supported by Gemini Live)
      if (videoTimerRef.current !== null) {
        window.clearInterval(videoTimerRef.current);
      }
      videoTimerRef.current = window.setInterval(() => {
        sendVideoFrame();
      }, 1000);

      // Send an immediate frame once video dimensions stabilize
      window.setTimeout(() => {
        sendVideoFrame();
      }, 300);

      return true;
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      const message = err instanceof Error ? err.message.toLowerCase() : "";
      if (
        inIframe ||
        message.includes("permissions policy") ||
        message.includes("disallowed")
      ) {
        setErrorMsg(
          "La fenêtre d'aperçu bloque le partage d'écran. Ouvre Vigie dans un nouvel onglet pour activer la vision en direct en même temps que ton micro."
        );
        setShowOpenTabLink(true);
      } else if (name === "NotAllowedError") {
        setErrorMsg(
          "Partage d'écran annulé ou refusé. Vérifie les réglages d'enregistrement d'écran du navigateur si besoin."
        );
      } else {
        setErrorMsg(
          "Impossible de démarrer le partage d'écran. Essaie dans un nouvel onglet."
        );
        setShowOpenTabLink(inIframe);
      }
      return false;
    }
  }, [sendVideoFrame, stopScreenShare]);

  const stopLiveSession = useCallback(() => {
    stopQueuedAudio();

    if (videoTimerRef.current !== null) {
      window.clearInterval(videoTimerRef.current);
      videoTimerRef.current = null;
    }
    if (speakingTimerRef.current !== null) {
      window.clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (micSourceRef.current) {
      micSourceRef.current.disconnect();
      micSourceRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      void inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
    if (outputAudioCtxRef.current) {
      void outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }
    outputGainRef.current = null;

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Already closed
      }
      wsRef.current = null;
    }

    setMicLevel(0);
    setModelSpeaking(false);
    setLiveStatus("idle");
  }, [stopQueuedAudio]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      stopLiveSession();
      stopScreenShare();
    };
  }, [stopLiveSession, stopScreenShare]);

  const startLiveSession = async (withScreen: boolean) => {
    setErrorMsg(null);
    setShowOpenTabLink(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg(
        "Le microphone n'est pas disponible dans cette fenêtre. Ouvre Vigie dans un nouvel onglet."
      );
      setShowOpenTabLink(isInsideIframe());
      return;
    }

    setLiveStatus("connecting");

    try {
      // Optionally ask for screen share first while user gesture is fresh
      if (withScreen && !screenStreamRef.current) {
        await startScreenShare();
      }

      // Open continuous mic stream with echo cancellation so game/voice output won't loop
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = micStream;

      // Setup 24kHz playback context for Gemini Live output
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      const gainNode = outputCtx.createGain();
      gainNode.gain.value = speakerMutedRef.current ? 0 : volumeRef.current;
      gainNode.connect(outputCtx.destination);
      outputAudioCtxRef.current = outputCtx;
      outputGainRef.current = gainNode;
      nextStartTimeRef.current = outputCtx.currentTime;

      // Setup 16kHz input context for raw PCM mic streaming
      const inputCtx = new AudioContext({ sampleRate: 16000 });
      inputAudioCtxRef.current = inputCtx;

      // Connect WebSocket to backend Gemini Live bridge
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${window.location.host}/api/live`);
      wsRef.current = ws;

      ws.onopen = () => {
        const normalizedGame = activeGame.trim().toLowerCase();
        const completedSteps = checklistItems
          .filter(
            (i) =>
              i.done &&
              (!normalizedGame || i.game.trim().toLowerCase() === normalizedGame)
          )
          .map((i) => i.text);

        ws.send(
          JSON.stringify({
            type: "start",
            game: activeGame.trim(),
            mode,
            spoilerLevel,
            voice,
            completedSteps,
          })
        );
      };

      ws.onmessage = (event) => {
        let msg: {
          type?: string;
          data?: string;
          text?: string;
          message?: string;
        };
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }

        if (msg.type === "ready") {
          setLiveStatus("live");
          if (screenStreamRef.current) {
            sendVideoFrame();
          }
          // Begin continuous mic capture without requiring any button hold
          const source = inputCtx.createMediaStreamSource(micStream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          micSourceRef.current = source;
          processorRef.current = processor;

          processor.onaudioprocess = (e) => {
            if (ws.readyState !== WebSocket.OPEN) return;
            const channel = e.inputBuffer.getChannelData(0);
            if (micMutedRef.current) {
              setMicLevel(0);
              return;
            }
            const level = getMicVolumeLevel(channel);
            setMicLevel(level);
            const pcmBase64 = float32ToPcm16Base64(channel);
            ws.send(JSON.stringify({ type: "audio", data: pcmBase64 }));
          };

          source.connect(processor);
          processor.connect(inputCtx.destination);
          return;
        }

        if (msg.type === "audio" && msg.data) {
          schedulePcmChunk(msg.data);
          return;
        }

        if (msg.type === "interrupted") {
          stopQueuedAudio();
          return;
        }

        if (msg.type === "inputTranscript" && msg.text) {
          appendTranscript("user", msg.text);
          return;
        }

        if (msg.type === "outputTranscript" && msg.text) {
          appendTranscript("assistant", msg.text);
          return;
        }

        if (msg.type === "error") {
          setErrorMsg(msg.message || "Erreur pendant la session en direct.");
          setLiveStatus("error");
          return;
        }

        if (msg.type === "closed") {
          stopLiveSession();
        }
      };

      ws.onerror = () => {
        setErrorMsg(
          "Connexion temps réel interrompue. Vérifie ta connexion et relance la session."
        );
        setLiveStatus("error");
      };

      ws.onclose = () => {
        if (liveStatusRef.current === "live" || liveStatusRef.current === "connecting") {
          stopLiveSession();
        }
      };
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError") {
        setErrorMsg(
          "Micro refusé. Autorise l'accès au microphone dans ton navigateur (ou ouvre Vigie dans un nouvel onglet)."
        );
        setShowOpenTabLink(isInsideIframe());
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Impossible de démarrer le micro en direct."
        );
      }
      stopLiveSession();
    }
  };

  // Send a single static image snapshot into the live conversation (useful fallback)
  const handleSendStaticImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = dataUrl.indexOf(",");
      if (commaIdx === -1) return;
      const base64 = dataUrl.slice(commaIdx + 1);
      if (wsRef.current?.readyState === WebSocket.OPEN && liveStatus === "live") {
        wsRef.current.send(JSON.stringify({ type: "video", data: base64 }));
        wsRef.current.send(
          JSON.stringify({
            type: "text",
            text: "Je viens de t'envoyer une capture de mon jeu, dis-moi brièvement ce que tu vois et ce que je devrais faire.",
          })
        );
        setFramesSent((n) => n + 1);
      } else {
        setErrorMsg(
          "Démarre d'abord le mode vocal en direct pour m'envoyer une capture."
        );
      }
    };
    reader.readAsDataURL(file);
  };

  const handleTextSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed) return;
    if (wsRef.current?.readyState !== WebSocket.OPEN || liveStatus !== "live") {
      setErrorMsg("Démarre d'abord la session vocale en direct.");
      return;
    }
    wsRef.current.send(JSON.stringify({ type: "text", text: trimmed }));
    appendTranscript("user", trimmed);
    setTextInput("");
  };

  const handleSaveTranscript = () => {
    if (transcript.length === 0) return;
    const md = transcript
      .map(
        (item) =>
          `**${item.role === "user" ? "Toi" : "Vigie"}** _(${formatClock(
            item.timestamp
          )})_ : ${item.text}`
      )
      .join("\n\n");
    onSaveToNotes(`Session vocale — ${activeGame.trim() || "Jeu"}`, md);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const isLive = liveStatus === "live";
  const isConnecting = liveStatus === "connecting";

  return (
    <div className="h-full flex flex-col xl:flex-row overflow-hidden">
      {/* Left: Live Monitor & Hands-free controls */}
      <div className="flex-1 min-w-0 overflow-y-auto px-5 sm:px-8 py-6">
        <div className="mx-auto max-w-4xl space-y-5">
          {/* Header */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs text-[#94A3B8]">
                Vocal mains libres · {activeGame.trim() || "Tous les jeux"}
              </p>
              <h1 className="font-display text-2xl font-bold text-[#F8FAFC] mt-0.5">
                Parle librement pendant que je vois ton écran
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isLive && !isConnecting ? (
                <button
                  type="button"
                  onClick={() => void startLiveSession(true)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] px-4 py-2 text-xs font-semibold text-[#0B0D11] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Phone className="h-4 w-4" />
                  <span>Démarrer vocal + écran</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopLiveSession}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 hover:bg-[#EF4444]/20 px-4 py-2 text-xs font-semibold text-[#FCA5A5] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <PhoneOff className="h-4 w-4" />
                  <span>Terminer la session</span>
                </button>
              )}
            </div>
          </div>

          {/* Live Screen Stage */}
          <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#0F1218] flex items-center justify-center">
            <video
              ref={videoRef}
              muted
              playsInline
              className={`h-full w-full object-contain ${
                screenActive ? "block" : "hidden"
              }`}
            />

            {!screenActive && (
              <div className="max-w-md px-6 text-center space-y-3">
                <Monitor className="h-9 w-9 text-[#64748B] mx-auto" />
                <p className="font-display text-lg font-semibold text-[#E2E8F0]">
                  {isLive
                    ? "Micro actif — aucun écran partagé"
                    : "Prêt pour une session en direct"}
                </p>
                <p className="text-sm text-[#94A3B8] leading-relaxed">
                  {isLive
                    ? "Tu peux déjà me parler librement sans appuyer. Ajoute ton écran pour que je voie ta partie en même temps."
                    : "Lance le mode mains libres : tu parles normalement pendant que tu joues, tu peux même me couper la parole et je vois ton écran en continu."}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {!isLive && !isConnecting ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void startLiveSession(true)}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] px-4 py-2 text-xs font-semibold text-[#0B0D11] transition-colors cursor-pointer"
                      >
                        <Phone className="h-4 w-4" />
                        <span>Vocal + écran</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void startLiveSession(false)}
                        className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#161B24] hover:bg-[#1E2532] px-4 py-2 text-xs font-medium text-[#F1F5F9] transition-colors cursor-pointer"
                      >
                        <Mic className="h-4 w-4 text-[#94A3B8]" />
                        <span>Micro seul</span>
                      </button>
                    </>
                  ) : isConnecting ? (
                    <span className="inline-flex items-center gap-2 text-xs text-[#FBBF24]">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Connexion en cours…</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void startScreenShare()}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] px-4 py-2 text-xs font-semibold text-[#0B0D11] transition-colors cursor-pointer"
                    >
                      <Monitor className="h-4 w-4" />
                      <span>Partager mon écran</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Minimal live status bar overlaid cleanly when active */}
            {(isLive || screenActive) && (
              <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
                <div className="flex items-center gap-3 rounded-lg bg-[#0B0D11]/85 border border-white/[0.1] px-3 py-1.5 text-xs text-[#E2E8F0]">
                  <span>
                    {modelSpeaking
                      ? "Vigie parle"
                      : isLive
                      ? micMuted
                        ? "Micro coupé"
                        : "En écoute continue"
                      : "Session inactive"}
                  </span>
                  {screenActive && (
                    <>
                      <span aria-hidden="true" className="text-[#64748B]">
                        ·
                      </span>
                      <span className="tabular-nums text-[#FBBF24]">
                        Écran 1 i/s ({framesSent})
                      </span>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Hands-free Control Deck */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#12161D] px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!isLive}
                onClick={() => setMicMuted((m) => !m)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                  micMuted
                    ? "border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]"
                    : "border-white/[0.1] bg-[#161B24] hover:bg-[#1E2532] text-[#F1F5F9]"
                }`}
              >
                {micMuted ? (
                  <>
                    <MicOff className="h-3.5 w-3.5" />
                    <span>Micro coupé</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5 text-[#F59E0B]" />
                    <span>Micro ouvert</span>
                  </>
                )}
              </button>

              {!screenActive ? (
                <button
                  type="button"
                  onClick={() => void startScreenShare()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#161B24] hover:bg-[#1E2532] px-3 py-1.5 text-xs font-medium text-[#F1F5F9] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Monitor className="h-3.5 w-3.5 text-[#94A3B8]" />
                  <span>Partager écran</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopScreenShare}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3 py-1.5 text-xs font-medium text-[#FBBF24] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <MonitorOff className="h-3.5 w-3.5" />
                  <span>Arrêter écran</span>
                </button>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleSendStaticImage(file);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={!isLive}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#161B24] hover:bg-[#1E2532] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] transition-colors whitespace-nowrap disabled:opacity-40 cursor-pointer"
                title="Envoyer une capture fixe dans la conversation vocale"
              >
                <ImagePlus className="h-3.5 w-3.5 text-[#94A3B8]" />
                <span>Envoyer capture</span>
              </button>
            </div>

            {/* Live mic level meter */}
            <div className="flex items-center gap-2 min-w-[120px]">
              <span className="text-xs text-[#94A3B8]">Micro</span>
              <div className="h-1.5 flex-1 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-[#F59E0B] transition-transform duration-75 origin-left"
                  style={{
                    transform: `scaleX(${isLive && !micMuted ? micLevel : 0})`,
                  }}
                />
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#EF4444]/30 bg-[#EF4444]/10 px-4 py-2.5 text-xs text-[#FCA5A5]">
              <span>{errorMsg}</span>
              {showOpenTabLink && (
                <a
                  href={
                    typeof window !== "undefined" ? window.location.href : "#"
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] px-3 py-1.5 font-semibold text-[#0B0D11] transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Ouvrir dans un nouvel onglet</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          )}

          {/* Optional written message during live call */}
          <form onSubmit={handleTextSubmit} className="flex gap-2">
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={
                isLive
                  ? "Ou écris un message rapide sans couper ton micro…"
                  : "Démarre la session vocale pour discuter en direct"
              }
              disabled={!isLive}
              className="min-w-0 flex-1 rounded-lg bg-[#12161D] border border-white/[0.08] px-3 py-2 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#F59E0B]/60 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!isLive || !textInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#181E29] border border-white/[0.12] hover:bg-[#222A39] disabled:opacity-40 px-3.5 py-2 text-xs font-medium text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Envoyer</span>
            </button>
          </form>
        </div>
      </div>

      {/* Right Column: Audio settings + Live Transcript */}
      <aside className="w-full xl:w-[340px] shrink-0 border-t xl:border-t-0 xl:border-l border-white/[0.07] bg-[#0F1218] flex flex-col max-h-[45%] xl:max-h-full">
        <div className="p-4 border-b border-white/[0.07] space-y-4 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-[#F8FAFC]">
              Audio & voix
            </h2>
            <button
              type="button"
              onClick={() => setSpeakerMuted((m) => !m)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer ${
                speakerMuted
                  ? "bg-[#EF4444]/15 text-[#FCA5A5]"
                  : "text-[#CBD5E1] hover:bg-white/[0.06]"
              }`}
            >
              {speakerMuted ? (
                <>
                  <VolumeX className="h-3.5 w-3.5" />
                  <span>Son coupé</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5 text-[#F59E0B]" />
                  <span>Son actif</span>
                </>
              )}
            </button>
          </div>

          <div>
            <label
              htmlFor="vigie-live-voice"
              className="block text-xs text-[#94A3B8] mb-1.5"
            >
              Voix du guide {isLive ? "(nouvelle session)" : ""}
            </label>
            <select
              id="vigie-live-voice"
              value={voice}
              disabled={isLive || isConnecting}
              onChange={(e) => setVoice(e.target.value)}
              className="w-full rounded-lg bg-[#161B24] border border-white/[0.08] px-3 py-1.5 text-sm text-[#F1F5F9] focus:outline-none focus:border-[#F59E0B]/60 disabled:opacity-60"
            >
              {VOICE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label} — {opt.style}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-3">
            <label
              htmlFor="vigie-live-volume"
              className="text-xs text-[#94A3B8] shrink-0"
            >
              Volume
            </label>
            <input
              id="vigie-live-volume"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={speakerMuted ? 0 : volume}
              onChange={(e) => {
                const val = Number(e.target.value);
                setVolume(val);
                if (val > 0 && speakerMuted) setSpeakerMuted(false);
              }}
              className="flex-1 accent-[#F59E0B]"
            />
            <span className="text-xs font-mono tabular-nums text-[#94A3B8] w-9 text-right">
              {speakerMuted ? "0%" : `${Math.round(volume * 100)}%`}
            </span>
          </div>
        </div>

        {/* Live Transcript */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#94A3B8]">
              Transcription en direct
            </p>
            {transcript.length > 0 && (
              <button
                type="button"
                onClick={handleSaveTranscript}
                className="inline-flex items-center gap-1 text-xs text-[#CBD5E1] hover:text-[#FBBF24] transition-colors cursor-pointer"
              >
                {savedNotice ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#FBBF24]" />
                    <span className="text-[#FBBF24]">Sauvé</span>
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="h-3.5 w-3.5" />
                    <span>Sauver</span>
                  </>
                )}
              </button>
            )}
          </div>

          {transcript.length === 0 ? (
            <p className="text-xs text-[#64748B] leading-relaxed">
              Une fois la session lancée, parle naturellement : tes questions et
              les réponses vocales de Vigie s'afficheront ici en temps réel.
            </p>
          ) : (
            <div className="space-y-2.5">
              {transcript.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-lg border p-3 ${
                    item.role === "user"
                      ? "border-white/[0.06] bg-[#161B24]"
                      : "border-[#F59E0B]/20 bg-[#141922]"
                  }`}
                >
                  <p className="text-xs text-[#64748B] mb-1 tabular-nums">
                    <span
                      className={
                        item.role === "assistant"
                          ? "font-medium text-[#FBBF24]"
                          : "font-medium text-[#CBD5E1]"
                      }
                    >
                      {item.role === "user" ? "Toi" : "Vigie"}
                    </span>{" "}
                    · {formatClock(item.timestamp)}
                  </p>
                  <p className="text-sm text-[#E2E8F0] leading-relaxed">
                    {item.text}
                  </p>
                </div>
              ))}
              <div ref={transcriptEndRef} />
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
