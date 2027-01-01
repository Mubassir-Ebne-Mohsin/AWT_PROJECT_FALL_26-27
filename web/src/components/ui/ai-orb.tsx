/*
 * From Uiverse.io by andrew-manzyk - https://uiverse.io/andrew-manzyk/young-walrus-64
 * MIT License, Copyright (c) andrew-manzyk (Andrew Manzyk)
 */
"use client";

import type { CSSProperties } from "react";
import { useId } from "react";

interface AiOrbProps {
  /** Rendered diameter in CSS pixels (scales the 100x100 Uiverse orb cleanly). */
  size?: number;
  className?: string;
}

export function AiOrb({ size = 26, className }: AiOrbProps) {
  const rawId = useId();
  const maskId = `sf-ai-orb-clip-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const scale = size / 100;

  return (
    <span
      className={`sf-ai-orb-slot${className ? ` ${className}` : ""}`}
      style={{ "--sf-orb-px": `${size}px` } as CSSProperties}
      aria-hidden="true"
    >
      <span
        className="sf-ai-orb"
        style={{ "--sf-orb-size": scale } as CSSProperties}
      >
        <svg width="100" height="100" viewBox="0 0 100 100" focusable="false">
          <defs>
            <mask id={maskId} className="sf-ai-orb-clipping">
              <polygon points="0,0 100,0 100,100 0,100" fill="black" />
              <polygon points="25,25 75,25 50,75" fill="white" />
              <polygon points="50,25 75,75 25,75" fill="white" />
              <polygon points="35,35 65,35 50,65" fill="white" />
              <polygon points="35,35 65,35 50,65" fill="white" />
              <polygon points="35,35 65,35 50,65" fill="white" />
              <polygon points="35,35 65,35 50,65" fill="white" />
            </mask>
          </defs>
        </svg>
        <span
          className="sf-ai-orb-box"
          style={{
            mask: `url(#${maskId})`,
            WebkitMask: `url(#${maskId})`,
          }}
        />
      </span>
    </span>
  );
}
