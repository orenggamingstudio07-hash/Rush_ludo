"use client";

import { useRef } from "react";

export function useImmediatePress(action, disabled = false) {
  const suppressNextClickRef = useRef(false);

  return {
    onPointerDown(event) {
      if (disabled || !action) {
        return;
      }

      suppressNextClickRef.current = true;
      event.preventDefault();
      event.stopPropagation();
      action();
    },
    onClick(event) {
      if (disabled || !action) {
        return;
      }

      event.stopPropagation();

      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        event.preventDefault();
        return;
      }

      action();
    },
  };
}
