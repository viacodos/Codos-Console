"use client";

import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

export interface AdminSelectOption {
  value: string;
  label: string;
}

interface AdminSelectProps {
  id?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  options: AdminSelectOption[];
  onChange?: (value: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export const AdminSelect: React.FC<AdminSelectProps> = ({
  id,
  name,
  value,
  defaultValue = "",
  options,
  onChange,
  ariaLabel,
  placeholder = "Select…",
  disabled = false,
  className = "",
}) => {
  const generatedId = useId();
  const listboxId = `${generatedId}-listbox`;
  const [internalValue, setInternalValue] = useState(defaultValue);
  const currentValue = value !== undefined ? value : internalValue;

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedIndex = options.findIndex((o) => o.value === currentValue);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const minWidth = Math.max(rect.width, 176);
    const maxWidth = Math.min(340, window.innerWidth - 16);
    const width = Math.min(Math.max(rect.width, minWidth), maxWidth);

    let left = rect.left;
    if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
    if (left < 8) left = 8;

    const estHeight = Math.min(268, options.length * 38 + 12);
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const openAbove = spaceBelow < estHeight && rect.top > spaceBelow;

    if (openAbove) {
      setMenuStyle({
        position: "fixed",
        left,
        bottom: window.innerHeight - rect.top + 6,
        width,
        maxHeight: Math.min(268, Math.max(120, rect.top - 16)),
        zIndex: 120,
      });
    } else {
      setMenuStyle({
        position: "fixed",
        left,
        top: rect.bottom + 6,
        width,
        maxHeight: Math.min(268, Math.max(120, spaceBelow)),
        zIndex: 120,
      });
    }
  }, [options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onReposition = () => updatePosition();
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", onOutside);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    document.addEventListener("keydown", onEscape, true);
    return () => {
      document.removeEventListener("pointerdown", onOutside);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
      document.removeEventListener("keydown", onEscape, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open || !menuRef.current) return;
    const el = menuRef.current.querySelector<HTMLButtonElement>(
      `[data-index="${activeIndex}"]`
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  const openMenu = (startIdx?: number) => {
    if (disabled || options.length === 0) return;
    const initial =
      typeof startIdx === "number"
        ? startIdx
        : selectedIndex >= 0
        ? selectedIndex
        : 0;
    setActiveIndex(initial);
    setOpen(true);
  };

  const commit = (index: number) => {
    const opt = options[index];
    if (!opt) return;
    if (value === undefined) setInternalValue(opt.value);
    onChange?.(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (
        event.key === "ArrowDown" ||
        event.key === "Enter" ||
        event.key === " "
      ) {
        event.preventDefault();
        openMenu();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        openMenu(Math.max(0, options.length - 1));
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
      setActiveIndex(Math.max(0, options.length - 1));
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      commit(activeIndex);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  const activeOptionId = open ? `${listboxId}-opt-${activeIndex}` : undefined;

  return (
    <>
      {name && <input type="hidden" name={name} value={currentValue} />}
      <button
        id={id}
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-label={ariaLabel}
        disabled={disabled}
        data-open={open ? "true" : "false"}
        className={`ops-select-trigger ${className}`}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleKeyDown}
      >
        <span className="ops-select-value">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`ops-select-chevron ${open ? "is-open" : ""}`}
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
            className="ops-select-menu"
            style={menuStyle}
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === currentValue;
              const isActive = idx === activeIndex;
              return (
                <button
                  key={opt.value}
                  id={`${listboxId}-opt-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-index={idx}
                  data-selected={isSelected ? "true" : "false"}
                  data-active={isActive ? "true" : "false"}
                  className="ops-select-option"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => commit(idx)}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && (
                    <Check className="ops-select-check" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
};
