"use client";

/* eslint-disable @next/next/no-img-element */

import { useState } from "react";
import {
  ProfileAvatarPickerDialog,
  UserProfileAvatar,
  useSelectedProfileAvatar,
} from "./avatar-picker";

export function formatCurrency(amount) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatCompactNumber(value) {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return "0";
  return Math.round(num).toLocaleString("en-IN");
}

export function formatCountdown(totalMilliseconds) {
  const safeMilliseconds = Math.max(0, totalMilliseconds);
  const totalSeconds = Math.ceil(safeMilliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function HistoryIcon(props) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="1em"
      height="1em"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path
        d="M12 8V12L14.5 14.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5.60423 5.60423L5.0739 5.0739V5.0739L5.60423 5.60423ZM4.33785 6.87061L3.58786 6.87438C3.58992 7.28564 3.92281 7.61853 4.33408 7.6206L4.33785 6.87061ZM6.87963 7.63339C7.29384 7.63547 7.63131 7.30138 7.63339 6.88717C7.63547 6.47296 7.30138 6.13549 6.88717 6.13341L6.87963 7.63339ZM5.07505 4.32129C5.07296 3.90708 4.7355 3.57298 4.32129 3.57506C3.90708 3.57715 3.57298 3.91462 3.57507 4.32882L5.07505 4.32129ZM3.75 12C3.75 11.5858 3.41421 11.25 3 11.25C2.58579 11.25 2.25 11.5858 2.25 12H3.75ZM16.8755 20.4452C17.2341 20.2378 17.3566 19.779 17.1492 19.4204C16.9418 19.0619 16.483 18.9393 16.1245 19.1468L16.8755 20.4452ZM19.1468 16.1245C18.9393 16.483 19.0619 16.9418 19.4204 17.1492C19.779 17.3566 20.2378 17.2341 20.4452 16.8755L19.1468 16.1245ZM5.14033 5.07126C4.84598 5.36269 4.84361 5.83756 5.13505 6.13191C5.42648 6.42626 5.90134 6.42862 6.19569 6.13719L5.14033 5.07126ZM18.8623 5.13786C15.0421 1.31766 8.86882 1.27898 5.0739 5.0739L6.13456 6.13456C9.33366 2.93545 14.5572 2.95404 17.8017 6.19852L18.8623 5.13786ZM5.0739 5.0739L3.80752 6.34028L4.86818 7.40094L6.13456 6.13456L5.0739 5.0739ZM4.33408 7.6206L6.87963 7.63339L6.88717 6.13341L4.34162 6.12062L4.33408 7.6206ZM5.08784 6.86684L5.07505 4.32129L3.57507 4.32882L3.58786 6.87438L5.08784 6.86684ZM12 3.75C16.5563 3.75 20.25 7.44365 20.25 12H21.75C21.75 6.61522 17.3848 2.25 12 2.25V3.75ZM12 20.25C7.44365 20.25 3.75 16.5563 3.75 12H2.25C2.25 17.3848 6.61522 21.75 12 21.75V20.25ZM16.1245 19.1468C14.9118 19.8483 13.5039 20.25 12 20.25V21.75C13.7747 21.75 15.4407 21.2752 16.8755 20.4452L16.1245 19.1468ZM20.25 12C20.25 13.5039 19.8483 14.9118 19.1468 16.1245L20.4452 16.8755C21.2752 15.4407 21.75 13.7747 21.75 12H20.25ZM6.19569 6.13719C7.68707 4.66059 9.73646 3.75 12 3.75V2.25C9.32542 2.25 6.90113 3.32791 5.14033 5.07126L6.19569 6.13719Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function MenuIcon(props) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="1em"
      height="1em"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path
        d="M4 6H20M4 12H20M4 18H20"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CoinChipIcon({ className = "" }) {
  return (
    <img
      src="/assets/coin-chip.webp"
      alt=""
      aria-hidden="true"
      className={`coin-chip-asset ${className}`.trim()}
      width={256}
      height={256}
      draggable={false}
    />
  );
}

export function WalletIcon(props) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1024 1024"
      width="1em"
      height="1em"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path
        d="M714.666667 597.333333a32 32 0 1 1 64 0 32 32 0 0 1-64 0z m-64 0a96 96 0 1 0 192 0 96 96 0 0 0-192 0z"
        fill="currentColor"
      />
      <path
        d="M53.333333 554.666667v-85.333334c0-79.530667-0.042667-142.421333 6.528-191.573333 6.741333-50.005333 20.906667-90.453333 52.864-122.368 31.914667-31.957333 72.362667-46.122667 122.410667-52.864C284.16 96 347.136 96 426.666667 96h170.666666c37.632 0 62.72-0.256 84.053334 5.461333a160 160 0 0 1 113.152 113.109334c4.053333 15.189333 5.034667 32.256 5.290666 54.357333 9.728 0.682667 18.901333 1.536 27.562667 2.688 38.4 5.162667 70.698667 16.213333 96.426667 41.941333 25.642667 25.685333 36.693333 58.026667 41.898666 96.426667 5.034667 37.461333 4.949333 85.248 4.949334 144.682667v85.333333c0 59.434667 0.085333 107.221333-4.949334 144.725333-5.162667 38.4-16.213333 70.698667-41.941333 96.426667-25.685333 25.642667-58.026667 36.693333-96.426667 41.898667-37.461333 5.034667-85.248 4.949333-144.682666 4.949333h-256c-79.530667 0-142.421333 0.042667-191.573334-6.528-50.005333-6.741333-90.453333-20.906667-122.368-52.864-31.957333-31.914667-46.122667-72.405333-52.864-122.410667C53.333333 697.173333 53.333333 634.197333 53.333333 554.666667z m64 0c0 81.365333 0.085333 139.136 5.973334 182.997333 5.76 42.922667 16.597333 67.669333 34.645333 85.717333 18.048 18.048 42.794667 28.885333 85.717333 34.645334 43.861333 5.930667 101.632 5.973333 182.997334 5.973333h256c61.226667 0 103.936-0.085333 136.149333-4.437333 31.317333-4.181333 47.914667-11.861333 59.733333-23.68 11.818667-11.818667 19.498667-28.416 23.68-59.733334 4.352-32.213333 4.437333-74.922667 4.437334-136.149333v-85.333333c0-61.226667-0.085333-103.936-4.437334-136.149334-4.181333-31.317333-11.861333-47.914667-23.68-59.733333-11.818667-11.818667-28.416-19.498667-59.733333-23.722667-32.213333-4.309333-74.922667-4.394667-136.149333-4.394666h-256a32 32 0 0 1 0-64h256c18.858667 0 36.565333 0.042667 53.12 0.213333-0.298667-18.688-1.024-28.032-3.072-35.712a96 96 0 0 0-67.882667-67.84c-11.178667-3.029333-25.770667-3.328-67.498667-3.328h-170.666666c-81.365333 0-139.136 0.042667-183.04 5.973333-42.88 5.76-67.626667 16.597333-85.674667 34.645334-18.048 18.048-28.885333 42.794667-34.645333 85.717333C117.333333 330.197333 117.333333 387.968 117.333333 469.333333v85.333334z"
        fill="currentColor"
      />
    </svg>
  );
}

export function SettingIcon(props) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="1em"
      height="1em"
      viewBox="0 0 1024 1024"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path
        fill="currentColor"
        d="M600.704 64a32 32 0 0 1 30.464 22.208l35.2 109.376c14.784 7.232 28.928 15.36 42.432 24.512l112.384-24.192a32 32 0 0 1 34.432 15.36L944.32 364.8a32 32 0 0 1-4.032 37.504l-77.12 85.12a357.12 357.12 0 0 1 0 49.024l77.12 85.248a32 32 0 0 1 4.032 37.504l-88.704 153.6a32 32 0 0 1-34.432 15.296L708.8 803.904c-13.44 9.088-27.648 17.28-42.368 24.512l-35.264 109.376A32 32 0 0 1 600.704 960H423.296a32 32 0 0 1-30.464-22.208L357.696 828.48a351.616 351.616 0 0 1-42.56-24.64l-112.32 24.256a32 32 0 0 1-34.432-15.36L79.68 659.2a32 32 0 0 1 4.032-37.504l77.12-85.248a357.12 357.12 0 0 1 0-48.896l-77.12-85.248A32 32 0 0 1 79.68 364.8l88.704-153.6a32 32 0 0 1 34.432-15.296l112.32 24.256c13.568-9.152 27.776-17.408 42.56-24.64l35.2-109.312A32 32 0 0 1 423.232 64H600.64zm-23.424 64H446.72l-36.352 113.088-24.512 11.968a294.113 294.113 0 0 0-34.816 20.096l-22.656 15.36-116.224-25.088-65.28 113.152 79.68 88.192-1.92 27.136a293.12 293.12 0 0 0 0 40.192l1.92 27.136-79.808 88.192 65.344 113.152 116.224-25.024 22.656 15.296a294.113 294.113 0 0 0 34.816 20.096l24.512 11.968L446.72 896h130.688l36.48-113.152 24.448-11.904a288.282 288.282 0 0 0 34.752-20.096l22.592-15.296 116.288 25.024 65.28-113.152-79.744-88.192 1.92-27.136a293.12 293.12 0 0 0 0-40.256l-1.92-27.136 79.808-88.128-65.344-113.152-116.288 24.96-22.592-15.232a287.616 287.616 0 0 0-34.752-20.096l-24.448-11.904L577.344 128zM512 320a192 192 0 1 1 0 384 192 192 0 0 1 0-384zm0 64a128 128 0 1 0 0 256 128 128 0 0 0 0-256z"
      />
    </svg>
  );
}

export function NotificationsIcon(props) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="1em"
      height="1em"
      viewBox="0 0 512 512"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path
        d="M427.68,351.43C402,320,383.87,304,383.87,217.35,383.87,138,343.35,109.73,310,96c-4.43-1.82-8.6-6-9.95-10.55C294.2,65.54,277.8,48,256,48S217.79,65.55,212,85.47c-1.35,4.6-5.52,8.71-9.95,10.53-33.39,13.75-73.87,41.92-73.87,121.35C128.13,304,110,320,84.32,351.43,73.68,364.45,83,384,101.61,384H410.49C429,384,438.26,364.39,427.68,351.43Z"
        style={{
          fill: "none",
          stroke: "currentColor",
          strokeLinecap: "round",
          strokeLinejoin: "round",
          strokeWidth: "36px",
        }}
      />
      <path
        d="M320,384v16a64,64,0,0,1-128,0V384"
        style={{
          fill: "none",
          stroke: "currentColor",
          strokeLinecap: "round",
          strokeLinejoin: "round",
          strokeWidth: "36px",
        }}
      />
    </svg>
  );
}

export function HeaderActionButton({
  icon,
  iconSrc,
  label,
  onClick,
  className = "",
  width,
  height,
}) {
  return (
    <button
      type="button"
      className={`main-header-action ${className}`.trim()}
      onClick={onClick}
      aria-label={label}
      disabled={!onClick}
    >
      {icon ? (
        icon
      ) : (
        <img
          src={iconSrc}
          alt=""
          width={width}
          height={height}
          draggable={false}
        />
      )}
    </button>
  );
}

export function MainHeader({
  profile,
  wallet,
  onOpenWallet,
  onNotifications,
  onUtilities,
}) {
  const displayName = profile?.displayName || "Guest Player";
  const [selectedAvatarId, setSelectedAvatarId] = useSelectedProfileAvatar();
  const [isAvatarPickerOpen, setIsAvatarPickerOpen] = useState(false);

  return (
    <>
      <header className="main-header-bar">
        <button
          type="button"
          className="main-header-avatar-trigger"
          onClick={() => setIsAvatarPickerOpen(true)}
          aria-label={`Change profile icon for ${displayName}`}
        >
          <div className="main-header-avatar-shell">
            <UserProfileAvatar
              avatarId={selectedAvatarId}
              displayName={displayName}
              className="main-header-avatar"
            />
          </div>
        </button>

        <strong className="main-header-name">{displayName}</strong>

        <button
          type="button"
          className="main-header-wallet"
          onClick={onOpenWallet}
          aria-label={`Open wallet. Balance ${formatCompactNumber(wallet.availableBalance)}`}
          disabled={!onOpenWallet}
        >
          <span className="main-header-wallet-icon" aria-hidden="true">
            <WalletIcon />
          </span>
          <span className="main-header-wallet-value">
            {formatCompactNumber(wallet.availableBalance)}
          </span>
        </button>

        <HeaderActionButton
          icon={<NotificationsIcon />}
          label="Open notifications"
          onClick={onNotifications}
          className="main-header-action-bell"
        />
        {onUtilities ? (
          <HeaderActionButton
            icon={<SettingIcon />}
            label="Open settings"
            onClick={onUtilities}
            className="is-settings"
          />
        ) : null}
      </header>

      <ProfileAvatarPickerDialog
        isOpen={isAvatarPickerOpen}
        displayName={displayName}
        selectedAvatarId={selectedAvatarId}
        onSelectAvatar={setSelectedAvatarId}
        onClose={() => setIsAvatarPickerOpen(false)}
      />
    </>
  );
}

export function MenuHeader({
  profile,
  wallet,
  onOpenWallet,
  onUtilities,
  onNotifications,
}) {
  return (
    <MainHeader
      profile={profile}
      wallet={wallet}
      onOpenWallet={onOpenWallet}
      onNotifications={onNotifications}
      onUtilities={onUtilities}
    />
  );
}

export function BoardHeader({
  profile,
  wallet,
  onUtilities,
  onOpenWallet,
  onNotifications,
}) {
  return (
    <MainHeader
      profile={profile}
      wallet={wallet}
      onOpenWallet={onOpenWallet}
      onNotifications={onNotifications}
      onUtilities={onUtilities}
    />
  );
}

export function GameScreenHeader({ wallet, onMenu, onOpenWallet, onHelp }) {
  return (
    <header className="game-header-bar">
      <button
        type="button"
        className="game-header-icon-button is-svg-icon"
        onClick={onMenu}
        aria-label="Open menu"
      >
        <MenuIcon />
      </button>

      <button
        type="button"
        className="game-header-wallet"
        onClick={onOpenWallet}
        aria-label={`Open wallet. Balance ${formatCompactNumber(wallet.availableBalance)}`}
        disabled={!onOpenWallet}
      >
        <span className="game-header-wallet-icon" aria-hidden="true">
          <WalletIcon />
        </span>
        <span className="game-header-wallet-value">
          {formatCompactNumber(wallet.availableBalance)}
        </span>
      </button>

      <button
        type="button"
        className="game-header-icon-button is-svg-icon"
        onClick={onHelp}
        aria-label="Open history"
      >
        <HistoryIcon />
      </button>
    </header>
  );
}
