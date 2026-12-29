"use client";

/* eslint-disable @next/next/no-img-element */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
} from "react";

const PROFILE_AVATAR_STORAGE_KEY = "ludo-profile-avatar-id";
const PROFILE_AVATAR_CHANGE_EVENT = "ludo-profile-avatar-changed";
const DEFAULT_USER_AVATAR_ID = "leo";

export const LOBBY_OPPONENT_AVATARS = [
  { id: "leo", label: "Leo", src: "/assets/avatars/leo.webp" },
  { id: "maya", label: "Maya", src: "/assets/avatars/maya.webp" },
  { id: "dev", label: "Dev", src: "/assets/avatars/dev.webp" },
  { id: "zara", label: "Zara", src: "/assets/avatars/zara.webp" },
  { id: "sam", label: "Sam", src: "/assets/avatars/sam.webp" },
  { id: "rohan", label: "Rohan", src: "/assets/avatars/rohan.webp" },
];

export const USER_PROFILE_AVATAR_OPTIONS = LOBBY_OPPONENT_AVATARS;

const USER_PROFILE_AVATAR_MAP = new Map(
  USER_PROFILE_AVATAR_OPTIONS.map((option) => [option.id, option]),
);

export function resolveUserAvatarOption(avatarId) {
  return (
    USER_PROFILE_AVATAR_MAP.get(avatarId) ?? USER_PROFILE_AVATAR_OPTIONS[0]
  );
}

function subscribeProfileAvatar(callback) {
  if (typeof window === "undefined") {
    return () => {};
  }

  const handleChange = () => callback();
  window.addEventListener("storage", handleChange);
  window.addEventListener(PROFILE_AVATAR_CHANGE_EVENT, handleChange);

  return () => {
    window.removeEventListener("storage", handleChange);
    window.removeEventListener(PROFILE_AVATAR_CHANGE_EVENT, handleChange);
  };
}

function getProfileAvatarSnapshot() {
  if (typeof window === "undefined") {
    return DEFAULT_USER_AVATAR_ID;
  }

  try {
    const stored = window.localStorage.getItem(PROFILE_AVATAR_STORAGE_KEY);
    return stored && USER_PROFILE_AVATAR_MAP.has(stored)
      ? stored
      : DEFAULT_USER_AVATAR_ID;
  } catch {
    return DEFAULT_USER_AVATAR_ID;
  }
}

function getServerProfileAvatarSnapshot() {
  return DEFAULT_USER_AVATAR_ID;
}

export function useSelectedProfileAvatar() {
  const selectedAvatarId = useSyncExternalStore(
    subscribeProfileAvatar,
    getProfileAvatarSnapshot,
    getServerProfileAvatarSnapshot,
  );

  const setSelectedAvatarId = useCallback((nextAvatarId) => {
    const resolvedId = USER_PROFILE_AVATAR_MAP.has(nextAvatarId)
      ? nextAvatarId
      : DEFAULT_USER_AVATAR_ID;

    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(PROFILE_AVATAR_STORAGE_KEY, resolvedId);
      } catch {}
      window.dispatchEvent(new CustomEvent(PROFILE_AVATAR_CHANGE_EVENT));
    }
  }, []);

  return [selectedAvatarId, setSelectedAvatarId];
}

function hashLobbySeed(seed) {
  const text = String(seed || "lobby");
  let hash = 2166136261;

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

export function rotateLobbyAvatars(seed, slotIndex) {
  const total = LOBBY_OPPONENT_AVATARS.length;
  const startOffset =
    (hashLobbySeed(`${seed}:${slotIndex}`) + slotIndex * 2) % total;

  return Array.from(
    { length: total },
    (_, index) => LOBBY_OPPONENT_AVATARS[(startOffset + index) % total],
  );
}

export function selectMatchedLobbyAvatar(orderedAvatars) {
  return orderedAvatars[1] ?? orderedAvatars[0];
}

export function resolveOpponentAvatarOption(seed, slotIndex = 0) {
  return selectMatchedLobbyAvatar(rotateLobbyAvatars(seed, slotIndex));
}

export function LobbyAvatarRound({ avatar, alt = "" }) {
  return (
    <span className="lobby-slot-avatar-circle">
      <img
        src={avatar.src}
        alt={alt}
        width={256}
        height={256}
        draggable={false}
      />
    </span>
  );
}

export function UserProfileAvatar({
  avatarId,
  displayName = "Guest Player",
  className = "",
}) {
  const option = resolveUserAvatarOption(avatarId);

  return (
    <span className={`user-profile-custom-avatar ${className}`.trim()}>
      <LobbyAvatarRound avatar={option} alt={`${displayName} profile`} />
    </span>
  );
}

export function CloseIcon(props) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="1em"
      height="1em"
      viewBox="-0.5 0 25 25"
      fill="none"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path
        d="M3 21.32L21 3.32001"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3 3.32001L21 21.32"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ProfileAvatarPickerDialog({
  isOpen,
  displayName = "Guest Player",
  selectedAvatarId,
  onSelectAvatar,
  onClose,
}) {
  const dialogRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  const activeOption = resolveUserAvatarOption(selectedAvatarId);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !isOpen) {
      return undefined;
    }

    if (!dialog.open) {
      dialog.showModal();
    }

    // Fallback light-dismiss for browsers lacking native closedby="any" support.
    let cleanupFallback = null;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutsideDialog = (event) => {
        const rect = dialog.getBoundingClientRect();
        return (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        );
      };
      const handlePointerDown = (event) => {
        pressedOutside = isOutsideDialog(event);
      };
      const handlePointerUp = (event) => {
        if (pressedOutside && isOutsideDialog(event)) {
          onCloseRef.current?.();
        }
        pressedOutside = false;
      };
      dialog.addEventListener("pointerdown", handlePointerDown);
      dialog.addEventListener("pointerup", handlePointerUp);
      cleanupFallback = () => {
        dialog.removeEventListener("pointerdown", handlePointerDown);
        dialog.removeEventListener("pointerup", handlePointerUp);
      };
    }

    return () => {
      cleanupFallback?.();
      if (dialog.open) {
        dialog.returnValue = "";
        dialog.close();
      }
    };
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      className="profile-avatar-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        onClose();
      }}
    >
      <div className="profile-avatar-card">
        <header className="profile-avatar-header">
          <div>
            <span className="panel-label">Profile Icon</span>
            <h1 id={titleId} className="profile-avatar-title">
              Choose Avatar
            </h1>
          </div>
          <button
            type="button"
            className="home-room-modal-close"
            onClick={onClose}
            aria-label="Close profile icon picker"
            autoFocus
          >
            <CloseIcon />
          </button>
        </header>

        <div className="profile-avatar-preview">
          <div className="profile-avatar-preview-badge">
            <UserProfileAvatar
              avatarId={activeOption.id}
              displayName={displayName}
              className="profile-avatar-preview-img"
            />
          </div>
          <div className="profile-avatar-preview-copy">
            <strong>{displayName}</strong>
            <span>Selected icon: {activeOption.label}</span>
          </div>
        </div>

        <div className="profile-avatar-grid" role="group" aria-label="Profile icons">
          {USER_PROFILE_AVATAR_OPTIONS.map((option) => {
            const isSelected = option.id === activeOption.id;

            return (
              <button
                key={option.id}
                type="button"
                className={`profile-avatar-option ${isSelected ? "is-selected" : ""}`}
                aria-pressed={isSelected}
                onClick={() => onSelectAvatar(option.id)}
              >
                <span className="profile-avatar-option-thumb">
                  <UserProfileAvatar
                    avatarId={option.id}
                    displayName={option.label}
                    className="profile-avatar-option-visual"
                  />
                  {isSelected ? (
                    <span className="profile-avatar-check" aria-hidden="true">
                      ✓
                    </span>
                  ) : null}
                </span>
                <span className="profile-avatar-option-label">
                  {option.label}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="profile-avatar-done-button"
          onClick={onClose}
        >
          Done
        </button>
      </div>
    </dialog>
  );
}
