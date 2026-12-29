"use client";

import { useEffect, useState } from "react";

export const soundController = {
  context: null,
  muted: false,
  diceRollAudio: null,
  matchStartAudio: null,
  tokenCaptureAudio: null,
  homeArrivalAudio: null,
  starLandAudio: null,
  matchWinAudio: null,
  matchLoseAudio: null,
  lobbyMusicAudio: null,
  lobbyMusicActive: false,

  setMuted(nextMuted) {
    this.muted = nextMuted;

    if (nextMuted) {
      this.pauseLobbyMusic();
      return;
    }

    if (this.lobbyMusicActive) {
      this.playLobbyMusic();
    }
  },

  ensureContext() {
    if (typeof window === "undefined") {
      return null;
    }

    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;

    if (!AudioContextCtor) {
      return null;
    }

    if (!this.context) {
      this.context = new AudioContextCtor();
    }

    if (this.context.state === "suspended") {
      this.context.resume().catch(() => {});
    }

    return this.context;
  },

  pulse({
    frequency,
    startTime,
    duration = 0.08,
    gain = 0.035,
    type = "sine",
    slideTo = null,
  }) {
    if (this.muted) {
      return;
    }

    const context = this.ensureContext();

    if (!context) {
      return;
    }

    const oscillator = context.createOscillator();
    const gainNode = context.createGain();
    const safeStartTime = startTime ?? context.currentTime;

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, safeStartTime);

    if (slideTo) {
      oscillator.frequency.exponentialRampToValueAtTime(
        slideTo,
        safeStartTime + duration,
      );
    }

    gainNode.gain.setValueAtTime(0.0001, safeStartTime);
    gainNode.gain.exponentialRampToValueAtTime(
      Math.max(gain, 0.0002),
      safeStartTime + 0.01,
    );
    gainNode.gain.exponentialRampToValueAtTime(
      0.0001,
      safeStartTime + duration,
    );

    oscillator.connect(gainNode);
    gainNode.connect(context.destination);
    oscillator.start(safeStartTime);
    oscillator.stop(safeStartTime + duration + 0.02);
  },

  click() {
    const context = this.ensureContext();

    if (!context) {
      return;
    }

    const start = context.currentTime;
    this.pulse({
      frequency: 760,
      slideTo: 560,
      duration: 0.05,
      gain: 0.085,
      type: "triangle",
      startTime: start,
    });
    this.pulse({
      frequency: 920,
      slideTo: 700,
      duration: 0.03,
      gain: 0.055,
      type: "sine",
      startTime: start + 0.012,
    });
  },

  tick() {
    const context = this.ensureContext();

    if (!context) {
      return;
    }

    this.pulse({
      frequency: 1180,
      slideTo: 960,
      duration: 0.05,
      gain: 0.022,
      type: "square",
      startTime: context.currentTime,
    });
  },

  turnChange() {
    const context = this.ensureContext();

    if (!context) {
      return;
    }

    const start = context.currentTime;
    [420, 560].forEach((frequency, index) => {
      this.pulse({
        frequency,
        duration: 0.08,
        gain: 0.03,
        type: "triangle",
        startTime: start + index * 0.07,
      });
    });
  },

  diceRollSpin() {
    if (this.muted || typeof window === "undefined") {
      return;
    }

    if (!this.diceRollAudio) {
      this.diceRollAudio = new window.Audio(
        "/sounds/frontend_public_sounds_DiceRolling.mp3",
      );
      this.diceRollAudio.preload = "auto";
    }

    this.diceRollAudio.currentTime = 0;
    this.diceRollAudio.play().catch(() => {});
  },

  diceRoll() {
    const context = this.ensureContext();

    if (!context || this.muted) {
      return;
    }

    const start = context.currentTime;
    this.pulse({
      frequency: 300,
      slideTo: 155,
      duration: 0.16,
      gain: 0.036,
      type: "triangle",
      startTime: start,
    });
    this.pulse({
      frequency: 540,
      slideTo: 360,
      duration: 0.11,
      gain: 0.015,
      type: "sine",
      startTime: start + 0.04,
    });
  },

  tokenStep() {
    if (this.muted || typeof window === "undefined") {
      return;
    }

    if (!this.tokenStepAudio) {
      this.tokenStepAudio = new window.Audio("/sounds/passingNext.mp3");
      this.tokenStepAudio.preload = "auto";
    }

    // Clone so multi-cell goti moves can overlap step sounds cleanly.
    const stepAudio = this.tokenStepAudio.cloneNode();
    stepAudio.play().catch(() => {});
  },

  starLand() {
    if (this.muted || typeof window === "undefined") {
      return;
    }

    if (!this.starLandAudio) {
      this.starLandAudio = new window.Audio("/sounds/star-land.mp3");
      this.starLandAudio.preload = "auto";
    }

    this.starLandAudio.currentTime = 0;
    this.starLandAudio.play().catch(() => {});
  },

  homeArrival() {
    if (this.muted || typeof window === "undefined") {
      return;
    }

    if (!this.homeArrivalAudio) {
      this.homeArrivalAudio = new window.Audio(
        "/sounds/freesound_gamestudio-great-success-384935.mp3",
      );
      this.homeArrivalAudio.preload = "auto";
    }

    this.homeArrivalAudio.currentTime = 0;
    this.homeArrivalAudio.play().catch(() => {});
  },

  matchWin() {
    if (this.muted || typeof window === "undefined") {
      return;
    }

    if (!this.matchWinAudio) {
      this.matchWinAudio = new window.Audio(
        "/sounds/u_ss015dykrt-brass-fanfare-with-timpani-and-winchimes-reverberated-146260.mp3",
      );
      this.matchWinAudio.preload = "auto";
    }

    this.matchWinAudio.currentTime = 0;
    this.matchWinAudio.play().catch(() => {});
  },

  matchLose() {
    if (this.muted || typeof window === "undefined") {
      return;
    }

    if (!this.matchLoseAudio) {
      this.matchLoseAudio = new window.Audio(
        "/sounds/alphix-game-over-417465.mp3",
      );
      this.matchLoseAudio.preload = "auto";
    }

    this.matchLoseAudio.currentTime = 0;
    this.matchLoseAudio.play().catch(() => {});
  },

  matchStart() {
    if (this.muted || typeof window === "undefined") {
      return;
    }

    if (!this.matchStartAudio) {
      this.matchStartAudio = new window.Audio("/sounds/ludoking_start.mp3");
      this.matchStartAudio.preload = "auto";
    }

    this.matchStartAudio.currentTime = 0;
    this.matchStartAudio.play().catch(() => {});
  },

  tokenCapture() {
    if (this.muted || typeof window === "undefined") {
      return;
    }

    if (!this.tokenCaptureAudio) {
      this.tokenCaptureAudio = new window.Audio("/sounds/fahhh_KcgAXfs.mp3");
      this.tokenCaptureAudio.preload = "auto";
    }

    this.tokenCaptureAudio.currentTime = 0;
    this.tokenCaptureAudio.play().catch(() => {});
  },

  playLobbyMusic() {
    if (this.muted || typeof window === "undefined" || !this.lobbyMusicActive) {
      return;
    }

    if (!this.lobbyMusicAudio) {
      this.lobbyMusicAudio = new window.Audio("/sounds/ludo_king.mp3");
      this.lobbyMusicAudio.preload = "auto";
      this.lobbyMusicAudio.loop = true;
      this.lobbyMusicAudio.volume = 0.45;
    }

    this.lobbyMusicAudio.play().catch(() => {});
  },

  pauseLobbyMusic() {
    if (this.lobbyMusicAudio) {
      this.lobbyMusicAudio.pause();
    }
  },

  setLobbyMusicActive(active) {
    this.lobbyMusicActive = active;

    if (active) {
      this.playLobbyMusic();
      return;
    }

    this.pauseLobbyMusic();

    if (this.lobbyMusicAudio) {
      this.lobbyMusicAudio.currentTime = 0;
    }
  },

  resumeLobbyMusicIfNeeded() {
    if (this.lobbyMusicActive) {
      this.playLobbyMusic();
    }
  },
};

export function useSoundUnlock() {
  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    const unlockSound = () => {
      soundController.ensureContext();
      soundController.resumeLobbyMusicIfNeeded();
    };

    window.addEventListener("pointerdown", unlockSound, { passive: true });
    window.addEventListener("keydown", unlockSound);

    return () => {
      window.removeEventListener("pointerdown", unlockSound);
      window.removeEventListener("keydown", unlockSound);
    };
  }, []);
}

export function useSoundSetting() {
  const [isSoundOn, setIsSoundOn] = useState(() => {
    if (typeof window === "undefined") {
      return true;
    }

    return window.localStorage.getItem("ludo-sound-muted") !== "true";
  });

  useEffect(() => {
    soundController.setMuted(!isSoundOn);

    if (typeof window !== "undefined") {
      window.localStorage.setItem(
        "ludo-sound-muted",
        isSoundOn ? "false" : "true",
      );
    }
  }, [isSoundOn]);

  return [isSoundOn, setIsSoundOn];
}

export function useLobbyBackgroundMusic(shouldPlay) {
  useEffect(() => {
    soundController.setLobbyMusicActive(shouldPlay);

    return () => {
      soundController.setLobbyMusicActive(false);
    };
  }, [shouldPlay]);
}

export function useGlobalButtonClickSound() {
  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    const handlePointerDown = (event) => {
      const target = event.target;

      if (!(target instanceof Element)) {
        return;
      }

      const button = target.closest("button");

      if (!button || button.disabled || button.dataset.soundSkip === "true") {
        return;
      }

      if (button.closest(".ludo-board-frame")) {
        return;
      }

      soundController.click();
    };

    window.addEventListener("pointerdown", handlePointerDown, true);

    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, []);
}
