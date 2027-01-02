"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ensureGuestSession,
  exitGame,
  getLaunchCloseUrl,
  isInsufficientBalanceError,
  isSessionExpiredError,
} from "@/app/lib/server-game";
import { soundController } from "@/app/components/shared/sound";
import { ludo30xApi } from "@/app/services/ludo30x/ludo30x-api";
import { connectLudo30xSocket } from "@/app/services/ludo30x/ludo30x-ws";
import {
  formatCoins,
  formatSignedCoins,
  generateClientRequestId,
  normalizeBetRecord,
  validatePendingSelections,
} from "@/app/services/ludo30x/ludo30x-types";
import { Ludo30xHeader } from "./components/Ludo30xHeader";
import { Ludo30xWalletCard } from "./components/Ludo30xWalletCard";
import { Ludo30xTableInfo } from "./components/Ludo30xTableInfo";
import { Ludo30xGameBoard } from "./components/Ludo30xGameBoard";
import { Ludo30xBettingPanel } from "./components/Ludo30xBettingPanel";
import { Ludo30xAutoRollPanel } from "./components/Ludo30xAutoRollPanel";
import { Ludo30xPlayerList } from "./components/Ludo30xPlayerList";
import { Ludo30xBetHistory } from "./components/Ludo30xBetHistory";
import { Ludo30xRoundHistory } from "./components/Ludo30xRoundHistory";
import { Ludo30xResultOverlay } from "./components/Ludo30xResultOverlay";
import { Ludo30xRulesModal } from "./components/Ludo30xRulesModal";
import { Ludo30xLiveGuide } from "./components/Ludo30xLiveGuide";
import {
  Ludo30xDisabledState,
  Ludo30xErrorState,
  Ludo30xLoadingState,
} from "./components/Ludo30xStates";
import "./ludo30x.css";

const DEFAULT_TABLE_ID = "main";
const EMPTY_STAKES = { RED: 0, GREEN: 0, BLUE: 0, YELLOW: 0 };

export function Ludo30xPage({ tableId = DEFAULT_TABLE_ID }) {
  const [session, setSession] = useState(null);
  const [config, setConfig] = useState(null);
  const [round, setRound] = useState(null);
  const [players, setPlayers] = useState([]);
  const [activePlayersCount, setActivePlayersCount] = useState(0);
  const [yourBets, setYourBets] = useState([]);
  const [autoRoll, setAutoRoll] = useState(null);
  const [recentResults, setRecentResults] = useState([]);
  const [walletBalance, setWalletBalance] = useState(null);

  const [bootLoading, setBootLoading] = useState(true);
  const [bootError, setBootError] = useState(null);
  const [disabledReason, setDisabledReason] = useState(null);

  const [wsStatus, setWsStatus] = useState("disconnected");
  const [muted, setMuted] = useState(soundController.muted);
  const [countdownSeconds, setCountdownSeconds] = useState(null);

  // Betting UI state
  const [selectedZone, setSelectedZone] = useState("RED");
  const [selectedChip, setSelectedChip] = useState(100);
  const [pendingStakes, setPendingStakes] = useState(EMPTY_STAKES);
  const [placingBet, setPlacingBet] = useState(false);
  const [canRetryTimeout, setCanRetryTimeout] = useState(false);
  const [betFeedback, setBetFeedback] = useState(null);
  const [walletFeedback, setWalletFeedback] = useState(null);

  // Auto Roll & History state
  const [autoRollBusy, setAutoRollBusy] = useState(false);
  const [autoRollFeedback, setAutoRollFeedback] = useState(null);
  const [desktopTab, setDesktopTab] = useState("guide"); // "guide" | "auto" | "history" | "rounds" | "players"
  const [mobileSheet, setMobileSheet] = useState(null); // null | "auto" | "activity"
  const [activityTab, setActivityTab] = useState("history"); // "history" | "rounds" | "players"
  const [betHistory, setBetHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(null);
  const [resultOverlay, setResultOverlay] = useState(null);
  const [rulesOpen, setRulesOpen] = useState(false);

  const sessionRef = useRef(null);
  const roundRef = useRef(null);
  const serverOffsetMsRef = useRef(0);
  const requestIdRef = useRef({ roundId: null, signature: "", clientRequestId: null });
  const settledBetsBufferRef = useRef(new Map()); // roundId -> normalized bet[]
  const wsControllerRef = useRef(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    roundRef.current = round;
  }, [round]);

  const applyTableStateSnapshot = useCallback((snapshot) => {
    if (!snapshot) return;

    if (snapshot.serverTime) {
      const serverTs = Date.parse(snapshot.serverTime);
      if (Number.isFinite(serverTs)) {
        serverOffsetMsRef.current = serverTs - Date.now();
      }
    }

    if (snapshot.config) {
      setConfig(snapshot.config);
      if (!snapshot.config.enabled) {
        setDisabledReason("LUDO 30X is currently disabled by server configuration.");
      } else {
        setDisabledReason(null);
      }
    }

    setRound(snapshot.round ?? null);
    setActivePlayersCount(Number(snapshot.activePlayersCount ?? 0));
    setPlayers(Array.isArray(snapshot.players) ? snapshot.players : []);
    setYourBets(Array.isArray(snapshot.yourBets) ? snapshot.yourBets : []);
    setAutoRoll(snapshot.autoRoll ?? null);
    setRecentResults(Array.isArray(snapshot.recentResults) ? snapshot.recentResults : []);

    if (snapshot.walletBalance !== undefined && snapshot.walletBalance !== null) {
      setWalletBalance(Number(snapshot.walletBalance));
    }
  }, []);

  const loadBetHistory = useCallback(async (tokenOverride = null) => {
    const token = tokenOverride ?? sessionRef.current?.sessionToken;
    if (!token) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const items = await ludo30xApi.getHistory(token, { page: 1, limit: 20 });
      setBetHistory(Array.isArray(items) ? items : []);
    } catch (err) {
      setHistoryError(err?.message || "Failed to load bet history.");
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const reconcileTableState = useCallback(async () => {
    const token = sessionRef.current?.sessionToken;
    if (!token) return;
    try {
      const snapshot = await ludo30xApi.getTableState(token, tableId);
      applyTableStateSnapshot(snapshot);
    } catch (err) {
      if (err?.status === 503) {
        setDisabledReason(err.message || "LUDO 30X is currently disabled.");
      }
    }
  }, [tableId, applyTableStateSnapshot]);

  const initializeGame = useCallback(async ({ resetFlags = true } = {}) => {
    if (resetFlags) {
      setBootLoading(true);
      setBootError(null);
      setDisabledReason(null);
    }

    try {
      const activeSession = await ensureGuestSession("Rush Player");
      setSession(activeSession);
      sessionRef.current = activeSession;

      const cfg = await ludo30xApi.getConfig(activeSession.sessionToken, tableId);
      setConfig(cfg);

      if (activeSession.isOperatorSession && !cfg?.operatorSettlementEnabled) {
        setDisabledReason(
          "LUDO 30X is restricted to Guest / Local-Coin sessions while external operator settlement is disabled.",
        );
        return;
      }

      if (!cfg?.enabled) {
        setDisabledReason("LUDO 30X is currently disabled on this server.");
        return;
      }

      const joinedState = await ludo30xApi.joinTable(activeSession.sessionToken, tableId);
      applyTableStateSnapshot(joinedState);
      loadBetHistory(activeSession.sessionToken);
    } catch (err) {
      if (err?.status === 503 || err?.status === 423) {
        setDisabledReason(err.message || "LUDO 30X is currently unavailable.");
      } else {
        setBootError(err?.message || "Unable to connect to LUDO 30X backend.");
      }
    } finally {
      setBootLoading(false);
    }
  }, [tableId, applyTableStateSnapshot, loadBetHistory]);

  // Initial mount bootstrap & clean table leave on unmount
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        initializeGame({ resetFlags: false });
      }
    });
    return () => {
      active = false;
      const token = sessionRef.current?.sessionToken;
      if (token) {
        ludo30xApi.leaveTable(token, tableId).catch(() => {});
      }
    };
  }, [initializeGame, tableId]);

  // Live ticket-authenticated WebSocket subscription
  useEffect(() => {
    if (!session?.sessionToken || !config?.enabled || disabledReason || bootError) {
      return undefined;
    }

    const handleEnvelope = (envelope) => {
      if (!envelope || !envelope.type) return;
      const payload = envelope.payload ?? {};

      if (envelope.serverTime) {
        const ts = Date.parse(envelope.serverTime);
        if (Number.isFinite(ts)) {
          serverOffsetMsRef.current = ts - Date.now();
        }
      }

      switch (envelope.type) {
        case "round_state": {
          const isBareRound = Boolean(payload?.roundId && payload?.round === undefined && payload?.players === undefined);
          if (!isBareRound) {
            applyTableStateSnapshot(payload);
            break;
          }
          const isNewRound = roundRef.current?.roundId !== payload.roundId;
          if (isNewRound) {
            settledBetsBufferRef.current.clear();
            setBetFeedback(null);
            setCanRetryTimeout(false);
            setYourBets([]);
          }
          setRound((prev) => ({
            ...(prev && !isNewRound ? prev : {}),
            roundId: payload.roundId,
            roundNumber: payload.roundNumber,
            status: payload.status ?? "BETTING_OPEN",
            bettingStartsAt: payload.bettingStartsAt,
            bettingEndsAt: payload.bettingEndsAt,
            winningZone: null,
            dice1: null,
            dice2: null,
            diceSum: null,
            crownTriggered: false,
            colorTotals: payload.colorTotals ?? { RED: 0, GREEN: 0, BLUE: 0, YELLOW: 0 },
            totalStake: Number(payload.totalStake ?? 0),
            boardEvaluations: null,
          }));
          if (isNewRound) {
            reconcileTableState();
          }
          break;
        }

        case "round_opened":
          settledBetsBufferRef.current.clear();
          setResultOverlay(null);
          setBetFeedback(null);
          setCanRetryTimeout(false);
          setYourBets([]);
          setRound((prev) => ({
            roundId: payload.roundId,
            roundNumber: payload.roundNumber,
            status: "BETTING_OPEN",
            bettingStartsAt: payload.bettingStartsAt,
            bettingEndsAt: payload.bettingEndsAt,
            winningZone: null,
            dice1: null,
            dice2: null,
            diceSum: null,
            crownTriggered: false,
            colorTotals: payload.colorTotals ?? { RED: 0, GREEN: 0, BLUE: 0, YELLOW: 0 },
            totalStake: 0,
            boardEvaluations: null,
            ...(prev?.roundId === payload.roundId ? { colorTotals: prev.colorTotals } : {}),
          }));
          reconcileTableState();
          break;

        case "bet_accepted":
          setRound((prev) =>
            prev && prev.roundId === payload.roundId
              ? {
                  ...prev,
                  colorTotals: payload.colorTotals ?? prev.colorTotals,
                  totalStake: Number(payload.totalStake ?? prev.totalStake),
                }
              : prev,
          );
          break;

        case "round_locked":
          setRound((prev) =>
            prev && prev.roundId === payload.roundId
              ? {
                  ...prev,
                  status: "BETTING_LOCKED",
                  colorTotals: payload.colorTotals ?? prev.colorTotals,
                  totalStake: Number(payload.totalStake ?? prev.totalStake),
                }
              : prev,
          );
          break;

        case "dice_rolled":
          soundController.playDiceRoll?.();
          setRound((prev) =>
            prev && prev.roundId === payload.roundId
              ? {
                  ...prev,
                  status: "ROLLING",
                  winningZone: payload.winningZone,
                  dice1: payload.dice1,
                  dice2: payload.dice2,
                  diceSum: payload.diceSum,
                  crownTriggered: Boolean(payload.crownTriggered),
                  boardEvaluations: payload.boardEvaluations ?? null,
                }
              : prev,
          );
          break;

        case "round_settled": {
          setRound((prev) =>
            prev && prev.roundId === payload.roundId
              ? {
                  ...prev,
                  status: "RESULT",
                  winningZone: payload.winningZone,
                  dice1: payload.dice1,
                  dice2: payload.dice2,
                  diceSum: payload.diceSum,
                  crownTriggered: Boolean(payload.crownTriggered),
                }
              : prev,
          );

          const buffered = settledBetsBufferRef.current.get(payload.roundId) ?? [];
          if (buffered.length > 0) {
            const totalNet = buffered.reduce((acc, b) => acc + Number(b.netProfit ?? 0), 0);
            if (totalNet > 0) soundController.playMatchWin?.();
            setResultOverlay({
              roundNumber: payload.roundNumber ?? roundRef.current?.roundNumber,
              winningZone: payload.winningZone,
              dice1: payload.dice1,
              dice2: payload.dice2,
              diceSum: payload.diceSum,
              crownTriggered: Boolean(payload.crownTriggered),
              bets: buffered,
            });
          }
          reconcileTableState();
          loadBetHistory();
          break;
        }

        case "round_voided":
          setRound((prev) =>
            prev && prev.roundId === payload.roundId
              ? { ...prev, status: "VOIDED" }
              : prev,
          );
          setBetFeedback({
            type: "info",
            message: `Round voided (${payload.reason || "recovery"}). Eligible stakes refunded.`,
          });
          reconcileTableState();
          loadBetHistory();
          break;

        case "bet_settled": {
          const normalized = normalizeBetRecord({
            betId: payload.betId,
            roundId: payload.roundId,
            roundNumber: roundRef.current?.roundNumber ?? 0,
            selections: payload.selections ?? [],
            uncappedTotalPayout: payload.uncappedTotalPayout,
            capApplied: payload.capApplied,
            cappedAmount: payload.cappedAmount,
            totalPayout: payload.totalPayout,
            netProfit: payload.netProfit,
            totalStake: (payload.selections ?? []).reduce((s, item) => s + Number(item.stakeCoins ?? 0), 0),
            status: "SETTLED",
          });
          if (normalized) {
            const map = settledBetsBufferRef.current;
            const list = map.get(payload.roundId) ?? [];
            if (!list.some((item) => item.betId === normalized.betId)) {
              map.set(payload.roundId, [...list, normalized]);
            }
          }
          break;
        }

        case "balance_updated": {
          const nextBal = Number(payload.walletBalance);
          const delta = Number(payload.deltaCoins ?? 0);
          if (Number.isFinite(nextBal)) {
            setWalletBalance(nextBal);
          }
          const reasonLabel =
            payload.reason === "BET_DEBIT"
              ? "Bet Debit"
              : payload.reason === "ROUND_SETTLEMENT"
                ? "Settlement Payout"
                : payload.reason === "VOID_REFUND"
                  ? "Void Refund"
                  : "Balance Update";
          setWalletFeedback({
            tone: delta >= 0 ? "positive" : "debit",
            message: `${reasonLabel}: ${formatSignedCoins(delta)} coins (Balance ${formatCoins(nextBal)})`,
          });
          break;
        }

        case "bet_rejected":
          setBetFeedback({
            type: "error",
            message: payload.message || "Bet rejected by server.",
          });
          break;

        case "auto_roll_updated":
          setAutoRoll(payload);
          setAutoRollFeedback({
            type: payload.status === "ACTIVE" ? "success" : "info",
            message: `Auto Roll status: ${payload.status} (${payload.remainingRounds} rounds left)`,
          });
          break;

        default:
          break;
      }
    };

    const controller = connectLudo30xSocket({
      tableId,
      getSessionToken: () => sessionRef.current?.sessionToken,
      onStatusChange: (nextStatus) => {
        setWsStatus(nextStatus);
        if (nextStatus === "connected") {
          reconcileTableState();
        }
      },
      onEnvelope: handleEnvelope,
      onError: () => {},
    });

    wsControllerRef.current = controller;
    return () => {
      controller.disconnect();
      wsControllerRef.current = null;
    };
  }, [
    session?.sessionToken,
    config?.enabled,
    disabledReason,
    bootError,
    tableId,
    applyTableStateSnapshot,
    reconcileTableState,
    loadBetHistory,
  ]);

  // Countdown tick aligned to server time + REST fallback reconciliation when phase ends or WS down
  useEffect(() => {
    if (!config?.enabled || disabledReason || bootError) {
      return undefined;
    }

    const tick = () => {
      const currentRound = roundRef.current;
      if (!currentRound?.bettingEndsAt) {
        setCountdownSeconds(null);
        return;
      }
      const endMs = Date.parse(currentRound.bettingEndsAt);
      if (!Number.isFinite(endMs)) {
        setCountdownSeconds(null);
        return;
      }
      const serverNowMs = Date.now() + serverOffsetMsRef.current;
      const remainingSec = Math.max(0, Math.ceil((endMs - serverNowMs) / 1000));
      setCountdownSeconds(remainingSec);
    };

    tick();
    const uiTimer = setInterval(tick, 250);
    const restFallbackTimer = setInterval(() => {
      if (wsStatus !== "connected" || (roundRef.current && roundRef.current.status !== "BETTING_OPEN")) {
        reconcileTableState();
      }
    }, 2000);

    return () => {
      clearInterval(uiTimer);
      clearInterval(restFallbackTimer);
    };
  }, [config?.enabled, disabledReason, bootError, wsStatus, reconcileTableState]);

  const validation = useMemo(
    () => validatePendingSelections(pendingStakes, config, yourBets, walletBalance),
    [pendingStakes, config, yourBets, walletBalance],
  );

  const userPlacedByColor = useMemo(() => {
    const totals = { RED: 0, GREEN: 0, BLUE: 0, YELLOW: 0 };
    for (const raw of yourBets ?? []) {
      const bet = normalizeBetRecord(raw);
      if (!bet || bet.status !== "PLACED") continue;
      for (const sel of bet.selections) {
        totals[sel.color] = (totals[sel.color] ?? 0) + sel.stakeCoins;
      }
    }
    return totals;
  }, [yourBets]);

  const handleAddStakeToColor = useCallback((color, chipAmount) => {
    setBetFeedback(null);
    setCanRetryTimeout(false);
    setPendingStakes((prev) => ({
      ...prev,
      [color]: Number(prev[color] ?? 0) + Number(chipAmount ?? 0),
    }));
  }, []);

  const handleClearSlip = useCallback(() => {
    setBetFeedback(null);
    setCanRetryTimeout(false);
    setPendingStakes(EMPTY_STAKES);
    requestIdRef.current = { roundId: null, signature: "", clientRequestId: null };
  }, []);

  const lastBetStakes = useMemo(() => {
    const latest = normalizeBetRecord((betHistory ?? [])[0]);
    if (!latest || !Array.isArray(latest.selections) || latest.selections.length === 0) {
      return null;
    }
    const next = { RED: 0, GREEN: 0, BLUE: 0, YELLOW: 0 };
    let total = 0;
    for (const sel of latest.selections) {
      const stake = Number(sel.stakeCoins ?? 0);
      if (stake > 0 && next[sel.color] !== undefined) {
        next[sel.color] += stake;
        total += stake;
      }
    }
    return total > 0 ? next : null;
  }, [betHistory]);

  const handleRebet = useCallback(() => {
    if (!lastBetStakes) return;
    setBetFeedback(null);
    setCanRetryTimeout(false);
    setPendingStakes(lastBetStakes);
  }, [lastBetStakes]);

  const handlePlaceBet = useCallback(async () => {
    const token = sessionRef.current?.sessionToken;
    const activeRound = roundRef.current;
    if (!token || !activeRound?.roundId || !validation.valid || placingBet) {
      return;
    }

    const signature = JSON.stringify(validation.selections);
    const prevReq = requestIdRef.current;
    const clientRequestId =
      canRetryTimeout && prevReq.roundId === activeRound.roundId && prevReq.signature === signature && prevReq.clientRequestId
        ? prevReq.clientRequestId
        : generateClientRequestId();

    requestIdRef.current = {
      roundId: activeRound.roundId,
      signature,
      clientRequestId,
    };

    setPlacingBet(true);
    setBetFeedback(null);
    setCanRetryTimeout(false);

    try {
      const receipt = await ludo30xApi.placeBet(token, activeRound.roundId, {
        clientRequestId,
        selections: validation.selections,
      });

      soundController.playButtonClick?.();
      setPendingStakes(EMPTY_STAKES);
      requestIdRef.current = { roundId: null, signature: "", clientRequestId: null };

      if (receipt?.walletBalance !== undefined && receipt?.walletBalance !== null) {
        setWalletBalance(Number(receipt.walletBalance));
      }
      setBetFeedback({
        type: "success",
        message: `Bet confirmed on Round #${receipt.roundNumber}: ${formatCoins(receipt.totalStake)} coins.`,
      });
      setWalletFeedback({
        tone: "debit",
        message: `Debited ${formatCoins(receipt.totalStake)} coins (Balance ${formatCoins(receipt.walletBalance)})`,
      });

      await Promise.all([reconcileTableState(), loadBetHistory(token)]);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        initializeGame();
        return;
      }
      if (err?.details?.isTimeout) {
        setCanRetryTimeout(true);
        setBetFeedback({
          type: "error",
          message: err.message,
        });
      } else if (isInsufficientBalanceError(err)) {
        setBetFeedback({
          type: "error",
          message: err.message || "Insufficient wallet balance.",
        });
      } else {
        setBetFeedback({
          type: "error",
          message: err?.message || "Failed to place bet.",
        });
      }
    } finally {
      setPlacingBet(false);
    }
  }, [validation, placingBet, canRetryTimeout, reconcileTableState, loadBetHistory, initializeGame]);

  const handleStartAutoRoll = useCallback(async (payload) => {
    const token = sessionRef.current?.sessionToken;
    if (!token || autoRollBusy) return;
    setAutoRollBusy(true);
    setAutoRollFeedback(null);
    try {
      const plan = await ludo30xApi.startAutoRoll(token, tableId, payload);
      setAutoRoll(plan);
      setAutoRollFeedback({
        type: "success",
        message: `Auto Roll active starting from Round #${plan.startFromRoundNumber} (${plan.remainingRounds} rounds).`,
      });
    } catch (err) {
      setAutoRollFeedback({
        type: "error",
        message: err?.message || "Could not start Auto Roll.",
      });
    } finally {
      setAutoRollBusy(false);
    }
  }, [tableId, autoRollBusy]);

  const handleStopAutoRoll = useCallback(async () => {
    const token = sessionRef.current?.sessionToken;
    if (!token || autoRollBusy) return;
    setAutoRollBusy(true);
    setAutoRollFeedback(null);
    try {
      const res = await ludo30xApi.stopAutoRoll(token, tableId);
      setAutoRoll((prev) => (prev ? { ...prev, status: res?.status ?? "STOPPED_USER" } : null));
      setAutoRollFeedback({
        type: "info",
        message: res?.stopped ? "Auto Roll stopped cleanly." : "No active Auto Roll plan found.",
      });
      await reconcileTableState();
    } catch (err) {
      setAutoRollFeedback({
        type: "error",
        message: err?.message || "Failed to stop Auto Roll.",
      });
    } finally {
      setAutoRollBusy(false);
    }
  }, [tableId, autoRollBusy, reconcileTableState]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !soundController.muted;
    soundController.setMuted(nextMuted);
    setMuted(nextMuted);
  }, []);

  const handleBack = useCallback(async () => {
    const closeUrl = getLaunchCloseUrl();
    if (closeUrl) {
      const token = sessionRef.current?.sessionToken;
      if (token) {
        try {
          await ludo30xApi.leaveTable(token, tableId);
        } catch {
          // Exit regardless
        }
      }
      exitGame(closeUrl);
      return;
    }
    await initializeGame();
  }, [tableId, initializeGame]);

  return (
    <main className="l30x-viewport">
      <div className="l30x-shell">
        <Ludo30xHeader
          playerName={session?.displayName || "Guest"}
          walletBalance={walletBalance}
          muted={muted}
          onToggleMute={handleToggleMute}
          onOpenRules={() => setRulesOpen(true)}
          onBack={handleBack}
        />

        {bootLoading ? (
          <Ludo30xLoadingState />
        ) : disabledReason ? (
          <Ludo30xDisabledState reason={disabledReason} onRetry={initializeGame} />
        ) : bootError ? (
          <Ludo30xErrorState
            message={bootError}
            onRetry={initializeGame}
          />
        ) : (
          <>
            <div className="l30x-main-grid">
              {/* Left Column: Round Status & Recent Strip + Game Board */}
              <div className="l30x-column l30x-left-col">
                <Ludo30xTableInfo
                  round={round}
                  activePlayersCount={activePlayersCount}
                  countdownSeconds={countdownSeconds}
                  wsStatus={wsStatus}
                  recentResults={recentResults}
                  onOpenActivity={() => {
                    setActivityTab("rounds");
                    setDesktopTab("rounds");
                    setMobileSheet("activity");
                  }}
                />

                <Ludo30xGameBoard
                  round={round}
                  selectedZone={selectedZone}
                  pendingStakes={pendingStakes}
                  userPlacedByColor={userPlacedByColor}
                  yourBets={yourBets}
                  canSelectZones={Boolean(config?.enabled) && round?.status === "BETTING_OPEN"}
                  onSelectZone={(zone) => {
                    setSelectedZone(zone);
                    if (round?.status === "BETTING_OPEN") {
                      handleAddStakeToColor(zone, selectedChip);
                    }
                  }}
                />
              </div>

              {/* Right Column: Quick Bet Dock + Desktop Inline Panel (Auto Roll / Bets / Rounds / Players) */}
              <div className="l30x-column l30x-right-col">
                <Ludo30xBettingPanel
                  config={config}
                  round={round}
                  availableBalance={walletBalance}
                  selectedZone={selectedZone}
                  selectedChip={selectedChip}
                  pendingStakes={pendingStakes}
                  yourBets={yourBets}
                  validation={validation}
                  placingBet={placingBet}
                  canRetryTimeout={canRetryTimeout}
                  canRebet={Boolean(lastBetStakes)}
                  betFeedback={betFeedback}
                  autoRollActive={autoRoll?.status === "ACTIVE"}
                  autoRollRemaining={autoRoll?.remainingRounds ?? 0}
                  betHistoryCount={betHistory.length}
                  onSelectZone={setSelectedZone}
                  onSelectChip={setSelectedChip}
                  onAddStakeToColor={handleAddStakeToColor}
                  onClearSlip={handleClearSlip}
                  onRebet={handleRebet}
                  onPlaceBet={handlePlaceBet}
                  onOpenAutoRoll={() => setMobileSheet("auto")}
                  onOpenActivity={() => setMobileSheet("activity")}
                />

                {/* Desktop Single-Screen Compact Side Tabs (Hidden on mobile where bottom drawer buttons are used) */}
                <section className="l30x-card l30x-desktop-dock" aria-label="Paytable, Auto Roll and History">
                  <div className="l30x-tabs l30x-tabs-5" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={desktopTab === "guide"}
                      className={`l30x-tab-btn ${desktopTab === "guide" ? "is-active" : ""}`.trim()}
                      onClick={() => setDesktopTab("guide")}
                    >
                      📖 Guide
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={desktopTab === "auto"}
                      className={`l30x-tab-btn ${desktopTab === "auto" ? "is-active" : ""}`.trim()}
                      onClick={() => setDesktopTab("auto")}
                    >
                      ⚡ Auto{autoRoll?.status === "ACTIVE" ? ` (${autoRoll.remainingRounds})` : ""}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={desktopTab === "history"}
                      className={`l30x-tab-btn ${desktopTab === "history" ? "is-active" : ""}`.trim()}
                      onClick={() => setDesktopTab("history")}
                    >
                      Bets ({betHistory.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={desktopTab === "rounds"}
                      className={`l30x-tab-btn ${desktopTab === "rounds" ? "is-active" : ""}`.trim()}
                      onClick={() => setDesktopTab("rounds")}
                    >
                      Rounds
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={desktopTab === "players"}
                      className={`l30x-tab-btn ${desktopTab === "players" ? "is-active" : ""}`.trim()}
                      onClick={() => setDesktopTab("players")}
                    >
                      Players ({activePlayersCount})
                    </button>
                  </div>

                  <div className="l30x-desktop-scroll">
                    {desktopTab === "guide" ? (
                      <Ludo30xLiveGuide
                        selectedZone={selectedZone}
                        sampleStake={Number(pendingStakes?.[selectedZone] || 0) || selectedChip}
                      />
                    ) : desktopTab === "auto" ? (
                      <Ludo30xAutoRollPanel
                        autoRoll={autoRoll}
                        pendingValidation={validation}
                        tableEnabled={Boolean(config?.enabled)}
                        busy={autoRollBusy}
                        feedback={autoRollFeedback}
                        embedded
                        onStartAutoRoll={handleStartAutoRoll}
                        onStopAutoRoll={handleStopAutoRoll}
                      />
                    ) : desktopTab === "history" ? (
                      <Ludo30xBetHistory
                        items={betHistory}
                        loading={historyLoading}
                        error={historyError}
                        onRetry={() => loadBetHistory()}
                      />
                    ) : desktopTab === "rounds" ? (
                      <Ludo30xRoundHistory results={recentResults} />
                    ) : (
                      <Ludo30xPlayerList players={players} currentUserId={session?.userId} />
                    )}
                  </div>
                </section>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Mobile Drawer: Auto Roll */}
      {mobileSheet === "auto" ? (
        <div
          className="l30x-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Auto Roll Drawer"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileSheet(null);
          }}
        >
          <div className="l30x-modal-card l30x-rules-modal">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 className="l30x-card-title" style={{ fontSize: "0.95rem" }}>Auto Roll</h2>
              <button
                type="button"
                className="l30x-secondary-btn"
                style={{ minHeight: "36px", padding: "0 0.7rem" }}
                onClick={() => setMobileSheet(null)}
              >
                ✕ Close
              </button>
            </div>
            <Ludo30xAutoRollPanel
              autoRoll={autoRoll}
              pendingValidation={validation}
              tableEnabled={Boolean(config?.enabled)}
              busy={autoRollBusy}
              feedback={autoRollFeedback}
              embedded
              onStartAutoRoll={handleStartAutoRoll}
              onStopAutoRoll={handleStopAutoRoll}
            />
          </div>
        </div>
      ) : null}

      {/* Mobile Drawer: Wallet, Bets, Rounds & Players */}
      {mobileSheet === "activity" ? (
        <div
          className="l30x-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Bets, Rounds & Players Drawer"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileSheet(null);
          }}
        >
          <div className="l30x-modal-card l30x-rules-modal">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 className="l30x-card-title" style={{ fontSize: "0.95rem" }}>Wallet &amp; Activity</h2>
              <button
                type="button"
                className="l30x-secondary-btn"
                style={{ minHeight: "36px", padding: "0 0.7rem" }}
                onClick={() => setMobileSheet(null)}
              >
                ✕ Close
              </button>
            </div>

            <Ludo30xWalletCard
              walletBalance={walletBalance}
              feedback={walletFeedback}
              minBet={config?.minBet}
              maxBetPerColor={config?.maxBetPerColor}
              maxTotalBetPerRound={config?.maxTotalBetPerRound}
            />

            <div className="l30x-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activityTab === "history"}
                className={`l30x-tab-btn ${activityTab === "history" ? "is-active" : ""}`.trim()}
                onClick={() => setActivityTab("history")}
              >
                My Bets ({betHistory.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activityTab === "rounds"}
                className={`l30x-tab-btn ${activityTab === "rounds" ? "is-active" : ""}`.trim()}
                onClick={() => setActivityTab("rounds")}
              >
                Rounds ({recentResults.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activityTab === "players"}
                className={`l30x-tab-btn ${activityTab === "players" ? "is-active" : ""}`.trim()}
                onClick={() => setActivityTab("players")}
              >
                Players ({activePlayersCount})
              </button>
            </div>

            {activityTab === "history" ? (
              <Ludo30xBetHistory
                items={betHistory}
                loading={historyLoading}
                error={historyError}
                onRetry={() => loadBetHistory()}
              />
            ) : activityTab === "rounds" ? (
              <Ludo30xRoundHistory results={recentResults} />
            ) : (
              <Ludo30xPlayerList players={players} currentUserId={session?.userId} />
            )}
          </div>
        </div>
      ) : null}

      <Ludo30xResultOverlay
        resultData={resultOverlay}
        onClose={() => setResultOverlay(null)}
      />

      <Ludo30xRulesModal
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
      />
    </main>
  );
}
