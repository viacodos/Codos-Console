"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

export interface MarketplaceSelectOption {
  value: string;
  label: string;
}

interface MarketplaceSelectProps {
  value: string;
  options: MarketplaceSelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  size?: "sm" | "md";
  className?: string;
}

function computeMenuStyle(trigger: HTMLButtonElement, count: number): React.CSSProperties {
  const rect = trigger.getBoundingClientRect();
  const width = Math.min(Math.max(rect.width, 160), window.innerWidth - 16);
  let left = rect.left;
  if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
  if (left < 8) left = 8;

  const estHeight = Math.min(260, count * 36 + 12);
  const spaceBelow = window.innerHeight - rect.bottom - 10;
  const openAbove = spaceBelow < estHeight && rect.top > spaceBelow;

  return openAbove
    ? {
        position: "fixed",
        left,
        bottom: window.innerHeight - rect.top + 6,
        width,
        maxHeight: Math.min(260, Math.max(120, rect.top - 16)),
        zIndex: 90,
      }
    : {
        position: "fixed",
        left,
        top: rect.bottom + 6,
        width,
        maxHeight: Math.min(260, Math.max(120, spaceBelow)),
        zIndex: 90,
      };
}

export function MarketplaceSelect({
  value,
  options,
  onChange,
  ariaLabel,
  size = "md",
  className = "",
}: MarketplaceSelectProps) {
  const listboxId = `${useId()}-listbox`;
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const reposition = useCallback(() => {
    if (triggerRef.current) {
      setMenuStyle(computeMenuStyle(triggerRef.current, options.length));
    }
  }, [options.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open, reposition]);

  const openMenu = () => {
    if (triggerRef.current) {
      setMenuStyle(computeMenuStyle(triggerRef.current, options.length));
    }
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  };

  const commit = (index: number) => {
    const option = options[index];
    if (option) onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
        event.preventDefault();
        openMenu();
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % options.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(options.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      commit(activeIndex);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  const sizeClass = size === "sm" ? "h-8 px-2.5 text-[11px]" : "h-9 px-3 text-xs";

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className={`inline-flex items-center justify-between gap-2 rounded-lg border border-slate-700/80 bg-[#0B1120] text-slate-100 transition hover:border-teal-400/70 focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/20 [[data-theme=light]_&]:border-slate-300 [[data-theme=light]_&]:bg-white [[data-theme=light]_&]:text-slate-900 cursor-pointer ${sizeClass} ${className}`}
      >
        <span className="truncate text-left">{selected?.label ?? value}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform ${
            open ? "rotate-180 text-teal-400" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open &&
        menuStyle &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            style={menuStyle}
            className="overflow-y-auto rounded-xl border border-slate-700/90 bg-[#0B1120] p-1 text-slate-100 shadow-2xl [[data-theme=light]_&]:border-slate-200 [[data-theme=light]_&]:bg-white [[data-theme=light]_&]:text-slate-900"
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isActive = idx === activeIndex;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => commit(idx)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                    isSelected
                      ? "bg-teal-500/15 font-semibold text-teal-300 [[data-theme=light]_&]:text-teal-700"
                      : isActive
                      ? "bg-slate-800/80 [[data-theme=light]_&]:bg-slate-100"
                      : "hover:bg-slate-800/70 [[data-theme=light]_&]:hover:bg-slate-100"
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
