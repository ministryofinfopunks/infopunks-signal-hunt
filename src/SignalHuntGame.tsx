import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

type Phase = "start" | "playing" | "results";
type PacketKind =
  | "real"
  | "noise"
  | "spam"
  | "trust"
  | "provider"
  | "fragment"
  | "artifact"
  | "pay"
  | "route";

type Packet = {
  id: number;
  kind: PacketKind;
  label: string;
  source: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  bornAt: number;
  ttl: number;
  rare?: boolean;
};

type Feedback = {
  id: number;
  text: string;
  x: number;
  y: number;
  tone: "good" | "bad" | "artifact";
};

type Stats = {
  realSignals: number;
  noiseClicked: number;
  artifacts: number;
  maxCombo: number;
};

const ROUND_SECONDS = 60;
const BEST_SCORE_KEY = "infopunks.signalHunt.bestScore";

const ranks = [
  { name: "Noise Goblin", min: 0 },
  { name: "Packet Intern", min: 900 },
  { name: "Signal Scout", min: 2400 },
  { name: "Trust Operator", min: 4200 },
  { name: "Narrative Cartographer", min: 6500 },
  { name: "Coordination Wizard", min: 9000 },
  { name: "Autonomous Internet Oracle", min: 12500 },
  { name: "Infopunk Prime", min: 17000 },
] as const;

const packetCatalog: Array<{
  kind: PacketKind;
  label: string;
  source: string;
  weight: number;
}> = [
  { kind: "real", label: "SIGNAL FORMING", source: "ORG", weight: 16 },
  { kind: "real", label: "NARRATIVE SPIKE", source: "CROWD", weight: 10 },
  { kind: "noise", label: "FAKE ALPHA", source: "???", weight: 14 },
  { kind: "noise", label: "UNKNOWN TELEMETRY", source: "???", weight: 12 },
  { kind: "spam", label: "BOT SWARM", source: "MIRROR", weight: 8 },
  { kind: "trust", label: "TRUST DROP", source: "UNKNOWN", weight: 7 },
  { kind: "provider", label: "PROVIDER DEGRADED", source: "LLM-7", weight: 8 },
  { kind: "fragment", label: "NARRATIVE FRAGMENT", source: "MEME", weight: 9 },
  { kind: "artifact", label: "CULTURAL ARTIFACT", source: "CULTURE", weight: 5 },
  { kind: "pay", label: "PAY.SH ENDPOINT", source: "PAY.SH", weight: 6 },
  { kind: "route", label: "ROUTE READY", source: "INFRA", weight: 7 },
];

const signalKinds = new Set<PacketKind>(["real", "fragment", "artifact", "pay", "route"]);
const dangerKinds = new Set<PacketKind>(["noise", "spam", "trust", "provider"]);

const feedSeeds = [
  "provider://mesh-7 OK",
  "agent://alpha-9 ACTIVE",
  "route://cognitive RECOMMENDED",
  "pay.sh//endpoint ONLINE",
  "swarm://botnet-4 DETECTED",
  "noise://entropy HIGH",
];

function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function weightedPacket(rand: () => number) {
  const total = packetCatalog.reduce((sum, item) => sum + item.weight, 0);
  let cursor = rand() * total;
  for (const item of packetCatalog) {
    cursor -= item.weight;
    if (cursor <= 0) return item;
  }
  return packetCatalog[0];
}

function getRank(score: number) {
  return [...ranks].reverse().find((rank) => score >= rank.min) ?? ranks[0];
}

function getNextRank(score: number) {
  return ranks.find((rank) => score < rank.min);
}

function makePacket(id: number, rand: () => number, elapsed: number): Packet {
  const base = weightedPacket(rand);
  const fromLeft = rand() > 0.5;
  const speed = 0.06 + rand() * 0.1;
  const rare = base.kind === "artifact";
  return {
    ...base,
    id,
    x: fromLeft ? -14 - rand() * 18 : 82 + rand() * 18,
    y: 10 + rand() * 72,
    vx: (fromLeft ? 1 : -1) * speed,
    vy: (rand() - 0.5) * 0.035,
    rot: -6 + rand() * 12,
    bornAt: elapsed,
    ttl: rare ? 9.5 : 7 + rand() * 3,
    rare,
  };
}

function makeOpeningPacket(id: number, rand: () => number, elapsed: number, index: number): Packet {
  const anchors = [
    [27, 22],
    [73, 22],
    [27, 50],
    [73, 50],
    [27, 76],
    [73, 76],
  ];
  const openingKinds: PacketKind[] = ["real", "noise", "route", "provider", "artifact", "fragment"];
  const catalogItem =
    packetCatalog.find((item) => item.kind === openingKinds[index % openingKinds.length]) ??
    packetCatalog[0];
  const packet = makePacket(id, rand, elapsed);
  const [x, y] = anchors[index % anchors.length];
  return {
    ...packet,
    kind: catalogItem.kind,
    label: catalogItem.label,
    source: catalogItem.source,
    rare: catalogItem.kind === "artifact",
    x: x + (rand() - 0.5) * 5,
    y: y + (rand() - 0.5) * 5,
    vx: (rand() - 0.5) * 0.05,
    vy: (rand() - 0.5) * 0.025,
    rot: [-5, 4, -3, 3, -2, 2][index % 6],
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function formatTimer(seconds: number) {
  return `00:${String(Math.max(0, Math.ceil(seconds))).padStart(2, "0")}`;
}

const initialStats: Stats = {
  realSignals: 0,
  noiseClicked: 0,
  artifacts: 0,
  maxCombo: 0,
};

export function SignalHuntGame() {
  const [phase, setPhase] = useState<Phase>("start");
  const [score, setScore] = useState(0);
  const [trust, setTrust] = useState(82);
  const [combo, setCombo] = useState(1);
  const [timeLeft, setTimeLeft] = useState(ROUND_SECONDS);
  const [packets, setPackets] = useState<Packet[]>([]);
  const [stats, setStats] = useState<Stats>(initialStats);
  const [bestScore, setBestScore] = useState(0);
  const [lastEvent, setLastEvent] = useState("RADAR IDLE");
  const [glitchUntil, setGlitchUntil] = useState(0);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [feed, setFeed] = useState<string[]>(feedSeeds);
  const [shieldCharges, setShieldCharges] = useState(1);
  const [scanCharges, setScanCharges] = useState(1);
  const [pingCharges, setPingCharges] = useState(1);
  const [artifactCharges, setArtifactCharges] = useState(1);
  const [shieldActive, setShieldActive] = useState(false);
  const [highlightUntil, setHighlightUntil] = useState(0);
  const [highlightedPacketId, setHighlightedPacketId] = useState<number | null>(null);
  const [artifactHunterUntil, setArtifactHunterUntil] = useState(0);
  const rngRef = useRef(createRng(7192));
  const idRef = useRef(1);
  const lastTickRef = useRef<number | null>(null);
  const spawnRef = useRef(0);
  const timeLeftRef = useRef(ROUND_SECONDS);
  const shieldActiveRef = useRef(false);
  const artifactHunterUntilRef = useRef(0);
  const variant = useMemo(() => {
    const value = new URLSearchParams(window.location.search).get("variant");
    return value === "a" || value === "b" || value === "c" ? value : "c";
  }, []);
  const roundSeconds = useMemo(() => {
    const value = Number(new URLSearchParams(window.location.search).get("round"));
    return Number.isFinite(value) && value > 4 ? value : ROUND_SECONDS;
  }, []);

  const rank = getRank(score);
  const nextRank = getNextRank(score);
  const isTrustUnstable = trust <= 0;
  const streak = Math.max(0, Math.round((combo - 1) * 5));
  const threat = trust < 22 ? "CRITICAL" : trust < 42 ? "UNSTABLE" : trust < 68 ? "ELEVATED" : "LOW";
  const threatLine =
    threat === "LOW"
      ? "Signal corridor stable"
      : threat === "ELEVATED"
        ? "Noise density rising"
        : threat === "UNSTABLE"
          ? "Spam activity detected"
          : "Trust collapse imminent";
  const shareText = `I scored ${score.toLocaleString()} SIGNAL in Infopunks: Signal Hunt.
Rank: ${rank.name}.
The internet is mostly noise.
radar.infopunks.fun`;

  useEffect(() => {
    const stored = Number(window.localStorage.getItem(BEST_SCORE_KEY) ?? 0);
    if (Number.isFinite(stored)) setBestScore(stored);
  }, []);

  useEffect(() => {
    if (phase !== "results") return;
    if (score > bestScore) {
      window.localStorage.setItem(BEST_SCORE_KEY, String(score));
      setBestScore(score);
    }
  }, [bestScore, phase, score]);

  const resetGame = useCallback(() => {
    rngRef.current = createRng(7192 + Date.now() % 997);
    idRef.current = 1;
    spawnRef.current = 0;
    lastTickRef.current = null;
    setScore(0);
    setTrust(82);
    setCombo(1);
    setTimeLeft(roundSeconds);
    timeLeftRef.current = roundSeconds;
    setPackets(
      Array.from({ length: 6 }, (_, index) =>
        makeOpeningPacket(idRef.current++, rngRef.current, rngRef.current() * 1.4, index),
      ),
    );
    setStats(initialStats);
    setLastEvent("SCANNING LIVE PACKETS");
    setFeed(feedSeeds);
    setFeedback([]);
    setShieldCharges(1);
    setScanCharges(1);
    setPingCharges(1);
    setArtifactCharges(1);
    setShieldActive(false);
    shieldActiveRef.current = false;
    setHighlightUntil(0);
    setHighlightedPacketId(null);
    setArtifactHunterUntil(0);
    artifactHunterUntilRef.current = 0;
    setGlitchUntil(0);
    setCopied(false);
    setPhase("playing");
  }, [roundSeconds]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("auto") === "1") {
      resetGame();
    }
  }, [resetGame]);

  useEffect(() => {
    if (phase !== "playing") return;
    let frame = 0;
    const tick = (now: number) => {
      const last = lastTickRef.current ?? now;
      const delta = Math.min(0.05, (now - last) / 1000);
      lastTickRef.current = now;

      let nextTime = timeLeftRef.current;
      setTimeLeft((current) => {
        const next = current - delta;
        nextTime = next;
        timeLeftRef.current = next;
        if (next <= 0) {
          setPhase("results");
          return 0;
        }
        return next;
      });

      spawnRef.current += delta;
      const elapsed = roundSeconds - Math.max(0, nextTime);
      const spawnEvery = nextTime < 15 ? 0.58 : 0.78;
      if (spawnRef.current >= spawnEvery) {
        spawnRef.current = 0;
        setPackets((current) => {
          const limit = window.innerWidth < 720 ? 7 : 12;
          let next = makePacket(idRef.current++, rngRef.current, elapsed);
          if (performance.now() < artifactHunterUntilRef.current && rngRef.current() > 0.55) {
            next = { ...next, kind: "artifact", label: "CULTURAL ARTIFACT", source: "CULTURE", rare: true };
          }
          const crowded = current.some(
            (packet) => Math.abs(packet.x - next.x) < 18 && Math.abs(packet.y - next.y) < 13,
          );
          if (crowded && current.length > 5) return current.slice(-(limit - 1));
          return [...current.slice(-(limit - 1)), next];
        });
      }

      setPackets((current) =>
        current
          .map((packet) => ({
            ...packet,
            x: packet.x + packet.vx * delta * 60,
            y: clamp(packet.y + packet.vy * delta * 60, 7, 84),
          }))
          .filter((packet) => elapsed - packet.bornAt < packet.ttl),
      );

      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, roundSeconds]);

  const handlePacket = useCallback(
    (packet: Packet) => {
      if (phase !== "playing") return;
      setPackets((current) => current.filter((item) => item.id !== packet.id));

      if (signalKinds.has(packet.kind)) {
        const artifactBoost = packet.kind === "artifact" ? 900 : 0;
        const routeBoost = packet.kind === "route" || packet.kind === "pay" ? 120 : 0;
        const trustPenalty = trust <= 0 ? 0.3 : 1;
        const points = Math.round((180 + artifactBoost + routeBoost) * combo * trustPenalty);
        setScore((value) => value + points);
        setCombo((value) => clamp(Number((value + (packet.rare ? 0.7 : 0.22)).toFixed(2)), 1, 6));
        setTrust((value) => clamp(value + (packet.kind === "artifact" ? 7 : 2), 0, 100));
        setStats((value) => ({
          realSignals: value.realSignals + 1,
          noiseClicked: value.noiseClicked,
          artifacts: value.artifacts + (packet.kind === "artifact" ? 1 : 0),
          maxCombo: Math.max(value.maxCombo, combo),
        }));
        const event = packet.kind === "artifact" ? "+ RARE ARTIFACT LOCKED" : `+ ${packet.label}`;
        setLastEvent(event);
        setFeed((value) => [`> signal://${packet.source.toLowerCase()} LOCKED`, ...value].slice(0, 7));
        setFeedback((value) => [
          ...value.slice(-4),
          {
            id: packet.id,
            text: `+${points}`,
            x: packet.x,
            y: packet.y,
            tone: packet.kind === "artifact" ? "artifact" : "good",
          },
        ]);
        return;
      }

      const trustLoss = packet.kind === "spam" ? 16 : packet.kind === "provider" ? 14 : 11;
      if (shieldActiveRef.current) {
        shieldActiveRef.current = false;
        setShieldActive(false);
        setLastEvent("TRUST SHIELD ABSORBED HIT");
        setFeed((value) => ["> shield://trust ABSORBED", ...value].slice(0, 7));
        setFeedback((value) => [
          ...value.slice(-4),
          { id: packet.id, text: "SHIELD", x: packet.x, y: packet.y, tone: "good" },
        ]);
        return;
      }
      setTrust((value) => clamp(value - trustLoss, 0, 100));
      setCombo(1);
      setStats((value) => ({ ...value, noiseClicked: value.noiseClicked + 1 }));
      setScore((value) => Math.max(0, value - (isTrustUnstable ? 260 : 90)));
      setLastEvent(packet.kind === "spam" ? "BOT SWARM: STATIC BLOOM" : `${packet.label}: TRUST HIT`);
      setFeed((value) => [`> ${packet.source.toLowerCase()}://${packet.label.toLowerCase().replaceAll(" ", "-")} DETECTED`, ...value].slice(0, 7));
      setFeedback((value) => [
        ...value.slice(-4),
        { id: packet.id, text: `-${trustLoss}`, x: packet.x, y: packet.y, tone: "bad" },
      ]);
      if (packet.kind === "spam" || packet.kind === "provider") {
        setGlitchUntil(performance.now() + 1400);
      }
    },
    [combo, isTrustUnstable, phase, shieldActive, trust],
  );

  useEffect(() => {
    if (feedback.length === 0) return;
    const timeout = window.setTimeout(() => {
      setFeedback((value) => value.slice(1));
    }, 780);
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  const activateScan = useCallback(() => {
    if (scanCharges <= 0) return;
    const target = packets.find((packet) => signalKinds.has(packet.kind));
    setScanCharges((value) => value - 1);
    setHighlightedPacketId(target?.id ?? null);
    setHighlightUntil(performance.now() + 1800);
    setLastEvent("SCAN & LOCK: SIGNAL REVEALED");
    setFeed((value) => ["> scan://lock REAL SIGNAL MARKED", ...value].slice(0, 7));
  }, [packets, scanCharges]);

  const activatePing = useCallback(() => {
    if (pingCharges <= 0) return;
    setPingCharges((value) => value - 1);
    setHighlightUntil(performance.now() + 1600);
    setLastEvent("PING SWEEP: WEAK SIGNALS LIT");
    setFeed((value) => ["> ping://sweep WEAK SIGNALS VISIBLE", ...value].slice(0, 7));
  }, [pingCharges]);

  const activateShield = useCallback(() => {
    if (shieldCharges <= 0) return;
    setShieldCharges((value) => value - 1);
    shieldActiveRef.current = true;
    setShieldActive(true);
    setLastEvent("TRUST SHIELD ARMED");
    setFeed((value) => ["> shield://trust ARMED", ...value].slice(0, 7));
  }, [shieldCharges]);

  const activateArtifactHunter = useCallback(() => {
    if (artifactCharges <= 0) return;
    setArtifactCharges((value) => value - 1);
    artifactHunterUntilRef.current = performance.now() + 6000;
    setArtifactHunterUntil(artifactHunterUntilRef.current);
    setLastEvent("ARTIFACT HUNTER: CULTURE WINDOW OPEN");
    setFeed((value) => ["> artifact://hunter WINDOW OPEN", ...value].slice(0, 7));
  }, [artifactCharges]);

  const copyShare = useCallback(async () => {
    try {
      if (navigator.share) {
        await navigator.share({ text: shareText, title: "Infopunks: Signal Hunt" });
      } else {
        await navigator.clipboard.writeText(shareText);
        setCopied(true);
      }
    } catch {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
    }
  }, [shareText]);

  const packetButtons = packets.filter((packet) => packet.x >= 14 && packet.x <= 86).map((packet) => (
    <button
      aria-label={`${packet.label}, ${dangerKinds.has(packet.kind) ? "noise, reduces trust" : "signal, increases score"}`}
      className={`packet packet-${packet.kind} ${
        highlightedPacketId === packet.id || (performance.now() < highlightUntil && signalKinds.has(packet.kind))
          ? "packet-highlight"
          : ""
      }`}
      data-testid={`packet-${packet.kind}`}
      key={packet.id}
      onClick={() => handlePacket(packet)}
      style={{ left: `${packet.x}%`, top: `${packet.y}%`, "--packet-rot": `${packet.rot}deg` } as CSSProperties}
      type="button"
    >
      <span className="packet-icon" aria-hidden="true">
        {getPacketIcon(packet.kind)}
      </span>
      <span className="packet-copy">
        <strong>{packet.label}</strong>
        <em>{getPacketValue(packet.kind)}</em>
        <small>SRC: {packet.source}</small>
      </span>
      <span className="packet-bars" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
    </button>
  ));

  return (
    <main className="signal-hunt" data-phase={phase} data-variant={variant}>
      <div className="radar-bg" aria-hidden="true" />
      <div className="scanline" aria-hidden="true" />

      <section className={`terminal-shell ${phase}`} aria-label="Infopunks Signal Hunt game">
        {phase !== "playing" && (
          <header className="topbar">
            <div className="brand-lockup">
              <div className="pixel-face" aria-hidden="true">☻</div>
              <div>
                <p>INFOPUNKS</p>
                <h1>Signal Hunt</h1>
              </div>
            </div>
            <a className="radar-link" href="https://radar.infopunks.fun" rel="noreferrer" target="_blank">
              View Radar
            </a>
          </header>
        )}

        {phase === "start" && (
          <div className="start-grid">
            <div className="hero-panel">
              <p className="eyebrow">LIVE FEED // AUTONOMOUS INTERNET</p>
              <h2>Infopunks: Signal Hunt</h2>
              <p className="subtitle">Find the real signal before the autonomous internet drowns in noise.</p>
              <div className="instruction-strip" aria-label="How to play">
                <span><b>Click signal.</b></span>
                <span><b>Avoid noise.</b></span>
                <span><b>Protect trust.</b></span>
                <span><b>Chase artifacts.</b></span>
              </div>
              <div className="start-actions">
                <button className="primary-action" data-testid="start-hunt" onClick={resetGame} type="button">
                  <span aria-hidden="true">⌖</span>
                  Start Hunt
                </button>
                <a className="secondary-action" href="https://radar.infopunks.fun" rel="noreferrer" target="_blank">
                  View Radar
                </a>
              </div>
            </div>

            <div className="preview-field" aria-hidden="true">
              <div className="preview-packet good">SIGNAL FORMING</div>
              <div className="preview-packet bad">FAKE ALPHA</div>
              <div className="preview-packet blue">ROUTE READY</div>
              <div className="artifact-core">✧</div>
            </div>
          </div>
        )}

        {phase === "playing" && (
          <div className="signal-gameplay-shell">
            <div className="cockpit-hud" aria-label="Game status">
              <div className="hud-brand cockpit-panel">
                <div>
                  <span>INFOPUNKS</span>
                  <strong>SIGNAL HUNT</strong>
                  <small>LIVE FEED // AUTONOMOUS INTERNET</small>
                </div>
                <div className="pixel-face hud-avatar" aria-hidden="true">☻</div>
              </div>
              <HudCard label="SIGNAL" value={score.toLocaleString()} tone="green">
                <SparkBars tone="green" />
              </HudCard>
              <HudCard label="TRUST" value={`${Math.round(trust)}%`} tone="amber">
                <SegmentMeter value={trust} />
              </HudCard>
              <HudCard label="COMBO" value={`x${combo.toFixed(1)}`} tone="magenta">
                <small>{streak} HIT STREAK</small>
              </HudCard>
              <HudCard label="TIME" value={formatTimer(timeLeft)} tone="blue">
                <span className="timer-ring" aria-hidden="true" />
              </HudCard>
              <HudCard label="RANK PREVIEW" value={rank.name} tone="green" compact>
                <SegmentMeter value={nextRank ? clamp((score / nextRank.min) * 100, 8, 100) : 100} />
              </HudCard>
            </div>

            <aside className="left-sidebar">
              <Panel title="HOW TO PLAY">
                <div className="how-list">
                  <InfoRow icon="☻" title="CLICK SIGNAL" text="Boost score & trust" tone="green" />
                  <InfoRow icon="!" title="AVOID NOISE" text="Lose trust" tone="red" />
                  <InfoRow icon="✦" title="FIND ARTIFACTS" text="Big score & combo" tone="amber" />
                </div>
              </Panel>
              <Panel title="THREAT LEVEL" className={`threat-panel ${threat.toLowerCase()}`}>
                <div className="sparkline" aria-hidden="true">
                  {Array.from({ length: 34 }, (_, index) => (
                    <i key={index} style={{ height: `${18 + ((index * 17 + Math.round(trust)) % 48)}px` }} />
                  ))}
                </div>
                <strong>{threat}</strong>
                <span>{threatLine}</span>
              </Panel>
              <div className="scout-strip">
                <div className="scout-id">
                  <div className="pixel-face" aria-hidden="true">☻</div>
                  <span>SCOUT #7192</span>
                  <small>REPUTATION: SIGNAL SEEKER</small>
                </div>
                <div className="best-mini">
                  <span>BEST SCORE</span>
                  <strong>{bestScore.toLocaleString()}</strong>
                </div>
              </div>
            </aside>

            <div className={`game-field ${performance.now() < glitchUntil ? "glitching" : ""}`} data-testid="game-field">
              <div className="arena-perspective" aria-hidden="true" />
              <div className="field-reticle" aria-hidden="true" />
              <div className={`central-artifact ${packets.some((packet) => packet.kind === "artifact") ? "active" : ""}`} aria-hidden="true">
                <span>✦</span>
                <strong>CULTURAL ARTIFACT</strong>
              </div>
              {packetButtons}
              {feedback.map((item) => (
                <span
                  className={`hit-feedback ${item.tone}`}
                  key={item.id}
                  style={{ left: `${item.x}%`, top: `${item.y}%` }}
                >
                  {item.text}
                </span>
              ))}
              <div className="field-status">
                <span>{lastEvent}</span>
                {isTrustUnstable && <strong>TRUST UNSTABLE: SCORING DEGRADED</strong>}
                {shieldActive && <strong className="shield-status">TRUST SHIELD ARMED</strong>}
              </div>
            </div>

            <aside className="right-sidebar">
              <Panel title="SYSTEM TOOLS">
                <div className="tool-grid">
                  <ToolButton count={scanCharges} icon="⌖" label="SCAN & LOCK" onClick={activateScan} tone="green" detail="Reveal 1 real signal" />
                  <ToolButton count={pingCharges} icon="◎" label="PING SWEEP" onClick={activatePing} tone="magenta" detail="Reveal weak signals" />
                  <ToolButton count={shieldCharges} icon="◇" label="TRUST SHIELD" onClick={activateShield} tone="blue" detail="Prevent next trust drop" active={shieldActive} />
                  <ToolButton count={artifactCharges} icon="✦" label="ARTIFACT HUNTER" onClick={activateArtifactHunter} tone="amber" detail="Higher artifact chance" active={performance.now() < artifactHunterUntil} />
                </div>
              </Panel>
              <Panel title="LIVE FEED" className="live-feed-panel">
                <div className="live-feed">
                  {feed.map((line, index) => (
                    <span key={`${line}-${index}`}>{line}</span>
                  ))}
                </div>
              </Panel>
            </aside>

            <footer className="cockpit-console">
              <span>// TIP: TRUST DECAYS WHEN YOU CLICK NOISE</span>
              <div className="console-radar" aria-hidden="true"><i /></div>
              <span>SCOUT #7192</span>
              <span>BEST: {bestScore.toLocaleString()}</span>
              <span>SOUND: ON</span>
              <span>PING: {22 + Math.round((100 - trust) / 9)}MS</span>
              <span aria-hidden="true">⚙</span>
            </footer>
          </div>
        )}

        {phase === "results" && (
          <div className="results-panel" data-testid="results-panel">
            <p className="eyebrow">HUNT COMPLETE</p>
            <h2>{score.toLocaleString()} SIGNAL</h2>
            <p className="rank-line">Rank: {rank.name}</p>
            <div className="stat-grid">
              <ResultStat label="Real signals found" value={stats.realSignals} />
              <ResultStat label="Noise clicked" value={stats.noiseClicked} />
              <ResultStat label="Artifacts found" value={stats.artifacts} />
              <ResultStat label="Max combo" value={`x${stats.maxCombo.toFixed(1)}`} />
              <ResultStat label="Final trust" value={`${Math.round(trust)}%`} />
              <ResultStat label="Best score" value={Math.max(bestScore, score).toLocaleString()} />
            </div>
            <textarea aria-label="Share text" readOnly value={shareText} />
            <div className="start-actions">
              <button className="primary-action" onClick={resetGame} type="button">Play Again</button>
              <button className="secondary-action button-like" onClick={copyShare} type="button">
                {copied ? "Copied" : "share" in navigator ? "Share Result" : "Copy Share Text"}
              </button>
              <a className="secondary-action" href="https://radar.infopunks.fun" rel="noreferrer" target="_blank">
                See the Real Radar
              </a>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}

function HudCard({
  children,
  compact,
  label,
  tone,
  value,
}: {
  children?: ReactNode;
  compact?: boolean;
  label: string;
  tone: "green" | "amber" | "magenta" | "blue";
  value: string;
}) {
  return (
    <div className={`hud-card ${tone} ${compact ? "compact" : ""}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {children}
    </div>
  );
}

function Panel({ children, className = "", title }: { children: ReactNode; className?: string; title: string }) {
  return (
    <section className={`cockpit-panel side-panel ${className}`}>
      <p className="panel-title">{title}</p>
      {children}
    </section>
  );
}

function InfoRow({
  icon,
  text,
  title,
  tone,
}: {
  icon: string;
  text: string;
  title: string;
  tone: "green" | "red" | "amber";
}) {
  return (
    <div className={`info-row ${tone}`}>
      <span aria-hidden="true">{icon}</span>
      <div>
        <strong>{title}</strong>
        <small>{text}</small>
      </div>
    </div>
  );
}

function ToolButton({
  active,
  count,
  detail,
  icon,
  label,
  onClick,
  tone,
}: {
  active?: boolean;
  count: number;
  detail: string;
  icon: string;
  label: string;
  onClick: () => void;
  tone: "green" | "magenta" | "blue" | "amber";
}) {
  return (
    <button
      aria-label={`${label}. ${detail}. ${count} charge${count === 1 ? "" : "s"} available`}
      className={`tool-button ${tone} ${active ? "active" : ""}`}
      disabled={count <= 0 && !active}
      onClick={onClick}
      type="button"
    >
      <span aria-hidden="true">{icon}</span>
      <strong>{label}</strong>
      <small>{active ? "ACTIVE" : detail}</small>
      <em>{count}</em>
    </button>
  );
}

function SparkBars({ tone }: { tone: "green" | "blue" | "magenta" | "amber" }) {
  return (
    <span className={`spark-bars ${tone}`} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

function SegmentMeter({ value }: { value: number }) {
  return (
    <span className="segment-meter" aria-hidden="true">
      {Array.from({ length: 10 }, (_, index) => (
        <i className={index < Math.round(value / 10) ? "on" : ""} key={index} />
      ))}
    </span>
  );
}

function getPacketIcon(kind: PacketKind) {
  if (kind === "artifact") return "✦";
  if (kind === "route") return "⌬";
  if (kind === "pay") return ">";
  if (kind === "provider") return "⌁";
  if (kind === "fragment") return "▤";
  return dangerKinds.has(kind) ? "!" : "◌";
}

function getPacketValue(kind: PacketKind) {
  if (kind === "artifact") return "+500";
  if (kind === "route") return "+150";
  if (kind === "pay") return "+100";
  if (kind === "fragment") return "+120";
  if (kind === "real") return "+150";
  if (kind === "provider") return "-140";
  if (kind === "spam") return "-150";
  if (kind === "trust") return "-120";
  return "-80";
}

function ResultStat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="result-stat">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
