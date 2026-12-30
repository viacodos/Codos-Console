"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { X, Loader2, ChevronDown, ChevronLeft, ChevronRight, Check, Search } from "lucide-react";

export function cn(
  ...inputs: (string | undefined | null | false)[]
): string {
  return inputs.filter(Boolean).join(" ");
}

export function triggerConfetti(): void {
  if (typeof document === "undefined") return;
  const colors = ["#14B8A6", "#2DD4BF", "#10B981", "#34D399", "#F59E0B"];
  const container = document.createElement("div");
  container.style.position = "fixed";
  container.style.inset = "0";
  container.style.pointerEvents = "none";
  container.style.zIndex = "9999";
  container.style.overflow = "hidden";
  document.body.appendChild(container);

  for (let i = 0; i < 65; i++) {
    const particle = document.createElement("div");
    const size = Math.random() * 8 + 5;
    particle.style.position = "absolute";
    particle.style.width = `${size}px`;
    particle.style.height = `${size * 0.6}px`;
    particle.style.backgroundColor =
      colors[Math.floor(Math.random() * colors.length)];
    particle.style.left = `${50 + (Math.random() - 0.5) * 35}%`;
    particle.style.top = "45%";
    particle.style.borderRadius = "2px";

    const angle = Math.random() * Math.PI * 2;
    const velocity = 120 + Math.random() * 240;
    const tx = Math.cos(angle) * velocity;
    const ty = Math.sin(angle) * velocity - 120;
    const rot = Math.random() * 720 - 360;

    particle.animate(
      [
        { transform: "translate(0, 0) rotate(0deg)", opacity: 1 },
        {
          transform: `translate(${tx}px, ${ty + 260}px) rotate(${rot}deg)`,
          opacity: 0,
        },
      ],
      {
        duration: 1200 + Math.random() * 700,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "forwards",
      }
    );
    container.appendChild(particle);
  }

  setTimeout(() => {
    container.remove();
  }, 2100);
}

interface CardProps {
  children: React.ReactNode;
  className?: string;
}

export const Card: React.FC<CardProps> = ({ children, className }) => {
  return (
    <div
      className={cn(
        "cc-card p-6",
        className
      )}
    >
      {children}
    </div>
  );
};

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "danger" | "ghost";
  size?: "sm" | "md" | "lg";
  isLoading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = "primary",
  size = "md",
  isLoading = false,
  className,
  disabled,
  ...props
}) => {
  const variants = {
    primary: "border border-transparent",
    secondary: "border border-transparent",
    outline:
      "bg-transparent hover:bg-slate-800/60 text-slate-300 border border-slate-700",
    danger:
      "bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/20 border border-rose-500/40",
    ghost: "bg-transparent hover:bg-slate-800/50 text-slate-400 hover:text-white",
  };

  const sizes = {
    sm: "px-3 py-1.5 text-xs rounded-lg gap-1.5",
    md: "px-4 py-2.5 text-xs sm:text-sm rounded-xl gap-2",
    lg: "px-6 py-3 text-sm rounded-xl gap-2.5",
  };

  return (
    <button
      data-variant={variant}
      aria-busy={isLoading}
      disabled={disabled || isLoading}
      className={cn(
        "cc-button inline-flex items-center justify-center font-semibold transition-all duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed",
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
};

interface BadgeProps {
  children: React.ReactNode;
  variant?: "default" | "success" | "warning" | "info" | "danger";
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = "default",
  className,
}) => {
  const styles = {
    default: "bg-slate-800/90 text-slate-300 border-slate-700",
    success: "bg-[#14B8A6]/15 text-[#14B8A6] border-[#14B8A6]/35",
    warning: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    info: "bg-[#14B8A6]/15 text-[#14B8A6] border-[#14B8A6]/35",
    danger: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border",
        styles[variant],
        className
      )}
    >
      {children}
    </span>
  );
};

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  icon?: React.ReactNode;
}

export const Input: React.FC<InputProps> = ({
  label,
  icon,
  className,
  ...props
}) => {
  return (
    <div className="space-y-1.5">
      {label && (
        <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
          {label}
        </label>
      )}
      <div className="relative">
        {icon && (
          <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none">
            {icon}
          </div>
        )}
        <input
          className={cn(
            "w-full rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#14B8A6] focus:ring-1 focus:ring-[#14B8A6] transition",
            icon ? "pl-10" : "",
            className
          )}
          {...props}
        />
      </div>
    </div>
  );
};

export interface SelectOption {
  value: string;
  label: string;
  keywords?: string;
}

export interface SelectGroup {
  label: string;
  options: SelectOption[];
}

interface SelectProps {
  id?: string;
  label?: string;
  options?: SelectOption[];
  groups?: SelectGroup[];
  value?: string;
  defaultValue?: string;
  onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  placeholder?: string;
  size?: "sm" | "md";
  icon?: React.ReactNode;
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  menuClassName?: string;
  "aria-label"?: string;
}

export const Select: React.FC<SelectProps> = ({
  id,
  label,
  options,
  groups,
  value,
  defaultValue,
  onChange,
  placeholder = "Select an option...",
  size = "md",
  icon,
  searchable,
  searchPlaceholder = "Search...",
  disabled = false,
  className,
  menuClassName,
  "aria-label": ariaLabel,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [menuPos, setMenuPos] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    width: number;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const normalizedGroups = useMemo<SelectGroup[]>(() => {
    if (groups && groups.length > 0) {
      return groups.filter((g) => g.options.length > 0);
    }
    return [{ label: "", options: options || [] }];
  }, [groups, options]);

  const flatOptions = useMemo(
    () => normalizedGroups.flatMap((g) => g.options),
    [normalizedGroups]
  );

  const isSearchEnabled = searchable ?? flatOptions.length >= 10;

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return normalizedGroups;
    const tokens = q.split(/\s+/).filter(Boolean);
    return normalizedGroups
      .map((g) => ({
        ...g,
        options: g.options.filter((o) => {
          const haystack = `${o.label} ${o.value} ${o.keywords ?? ""}`.toLowerCase();
          return tokens.every((token) => haystack.includes(token));
        }),
      }))
      .filter((g) => g.options.length > 0);
  }, [normalizedGroups, searchQuery]);

  const filteredFlat = useMemo(
    () => filteredGroups.flatMap((g) => g.options),
    [filteredGroups]
  );

  const activeValue = value !== undefined ? value : defaultValue;
  const selectedOption = flatOptions.find((o) => o.value === activeValue);

  const emitSelection = useCallback(
    (opt: SelectOption) => {
      if (onChange) {
        const syntheticEvent = {
          target: { value: opt.value },
          currentTarget: { value: opt.value },
        } as unknown as React.ChangeEvent<HTMLSelectElement>;
        onChange(syntheticEvent);
      }
      setIsOpen(false);
      triggerRef.current?.focus();
    },
    [onChange]
  );

  const openMenu = useCallback(() => {
    if (disabled || !triggerRef.current) return;
    setPortalHost(triggerRef.current.closest("dialog") ?? document.body);
    const rect = triggerRef.current.getBoundingClientRect();
    const minMenuWidth = Math.max(rect.width, size === "sm" ? 190 : 220);
    const clampedLeft = Math.max(
      12,
      Math.min(rect.left, window.innerWidth - minMenuWidth - 12)
    );
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < 250 && rect.top > 250;

    setMenuPos({
      left: clampedLeft,
      width: minMenuWidth,
      top: openUpward ? undefined : rect.bottom + 6,
      bottom: openUpward ? window.innerHeight - rect.top + 6 : undefined,
    });
    setSearchQuery("");
    const currentIdx = flatOptions.findIndex((o) => o.value === activeValue);
    setHighlightedIndex(currentIdx >= 0 ? currentIdx : 0);
    setIsOpen(true);

    if (isSearchEnabled) {
      window.requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
  }, [disabled, size, flatOptions, activeValue, isSearchEnabled]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleViewportChange = (e: Event) => {
      if (e.type === "scroll" && menuRef.current?.contains(e.target as Node)) {
        return;
      }
      setIsOpen(false);
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, [isOpen]);

  const handleTriggerKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!isOpen) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredFlat.length > 0 ? (prev + 1) % filteredFlat.length : 0
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredFlat.length > 0
          ? (prev - 1 + filteredFlat.length) % filteredFlat.length
          : 0
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const targetOpt = filteredFlat[highlightedIndex];
      if (targetOpt) emitSelection(targetOpt);
    }
  };

  let optionRenderCursor = -1;

  return (
    <div ref={containerRef} className="space-y-1.5 relative">
      {label && (
        <label
          htmlFor={id}
          className="block text-xs font-semibold uppercase tracking-wider text-slate-300"
        >
          {label}
        </label>
      )}

      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel || label}
        onClick={() => (isOpen ? setIsOpen(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className={cn(
          "cc-select-trigger w-full inline-flex items-center justify-between gap-2 rounded-xl bg-slate-950/90 hover:bg-slate-900 border border-slate-800/90 hover:border-slate-700 text-left text-white transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none",
          size === "sm"
            ? "px-3 py-1.5 text-xs font-semibold"
            : "px-3.5 py-2.5 text-sm",
          isOpen &&
            "border-[#14B8A6] ring-2 ring-[#14B8A6]/20 shadow-lg shadow-[#14B8A6]/10",
          className
        )}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {icon && <span className="shrink-0 flex items-center">{icon}</span>}
          <span
            className={cn(
              "truncate",
              !selectedOption && "text-slate-400 font-normal"
            )}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200",
            isOpen && "rotate-180 text-[#14B8A6]"
          )}
        />
      </button>

      {isOpen &&
        menuPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={{
              left: menuPos.left,
              top: menuPos.top,
              bottom: menuPos.bottom,
              width: menuPos.width,
              maxWidth: "calc(100vw - 24px)",
            }}
            className={cn(
              "cc-select-menu fixed z-[90] rounded-xl border border-slate-700/80 bg-[#0B1221]/95 backdrop-blur-xl shadow-2xl shadow-black/60 p-1.5 animate-in fade-in zoom-in-95 duration-100",
              menuClassName
            )}
          >
            {isSearchEnabled && (
              <div className="p-1 mb-1">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setHighlightedIndex(0);
                    }}
                    onKeyDown={handleTriggerKeyDown}
                    placeholder={searchPlaceholder}
                    className="cc-select-search w-full rounded-lg bg-slate-950/90 border border-slate-800 pl-8 pr-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#14B8A6]"
                  />
                </div>
              </div>
            )}

            <div className="max-h-64 overflow-y-auto cc-select-scroll space-y-0.5">
              {filteredFlat.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-4">
                  No matching options
                </p>
              ) : (
                filteredGroups.map((group) => (
                  <div key={group.label || "__default"}>
                    {group.label && (
                      <div className="px-2.5 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        {group.label}
                      </div>
                    )}
                    {group.options.map((opt) => {
                      optionRenderCursor += 1;
                      const currentIndex = optionRenderCursor;
                      const isSelected = opt.value === activeValue;
                      const isHighlighted = currentIndex === highlightedIndex;
                      return (
                        <button
                          key={`${group.label}_${opt.value}`}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onMouseEnter={() => setHighlightedIndex(currentIndex)}
                          onClick={() => emitSelection(opt)}
                          className={cn(
                            "cc-select-option w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-left transition-colors cursor-pointer",
                            isSelected
                              ? "cc-select-option-selected bg-[#14B8A6]/15 text-[#2DD4BF] font-semibold"
                              : isHighlighted
                                ? "bg-slate-800/80 text-white"
                                : "text-slate-300 hover:bg-slate-800/60 hover:text-white"
                          )}
                        >
                          <span className="truncate">{opt.label}</span>
                          {isSelected && (
                            <Check className="w-3.5 h-3.5 text-[#14B8A6] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>,
          portalHost ?? document.body
        )}
    </div>
  );
};

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  drawer?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  drawer,
  className,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !isOpen) return;
    dialog.showModal();
    return () => dialog.close();
  }, [isOpen]);
  if (!isOpen) return null;
  return createPortal(
    <dialog ref={ref} aria-label={title} className={cn("cc-dialog", drawer && "cc-drawer", className)}
      onCancel={e => { e.preventDefault(); onClose(); }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="p-4 sm:p-6">
        <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-800">
          <h3 className="text-base font-bold text-white">{title}</h3>
          <button type="button" aria-label="Close dialog" onClick={onClose} className="p-2 rounded-lg text-slate-400 hover:bg-slate-800">
            <X size={18}/>
          </button>
        </div>
        {children}
      </div>
    </dialog>, document.body
  );
};

interface AudioVisualizerOrbProps {
  isActive: boolean;
  isConnecting?: boolean;
  volumeLevel?: number;
}

export const AudioVisualizerOrb: React.FC<AudioVisualizerOrbProps> = ({
  isActive,
  isConnecting = false,
  volumeLevel = 0,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId: number;
    let phase = 0;

    const render = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h / 2;
      const baseRadius = 38;
      const dynamicBoost = isActive ? volumeLevel * 22 : isConnecting ? 6 : 2;

      for (let ring = 3; ring >= 1; ring--) {
        ctx.beginPath();
        const r =
          baseRadius +
          ring * 12 +
          Math.sin(phase + ring) * (isActive ? 8 : 2) +
          dynamicBoost;
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = isActive
          ? `rgba(20, 184, 166, ${0.22 / ring})`
          : `rgba(148, 163, 184, ${0.08 / ring})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      const grad = ctx.createRadialGradient(
        cx - 10,
        cy - 10,
        6,
        cx,
        cy,
        baseRadius + dynamicBoost * 0.6
      );
      if (isActive) {
        grad.addColorStop(0, "#2DD4BF");
        grad.addColorStop(0.6, "#14B8A6");
        grad.addColorStop(1, "#0D9488");
      } else if (isConnecting) {
        grad.addColorStop(0, "#2DD4BF");
        grad.addColorStop(1, "#0F766E");
      } else {
        grad.addColorStop(0, "#475569");
        grad.addColorStop(1, "#1e293b");
      }

      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius + dynamicBoost * 0.4, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      phase += isActive ? 0.09 : 0.03;
      animId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(animId);
  }, [isActive, isConnecting, volumeLevel]);

  return (
    <div className="flex flex-col items-center justify-center">
      <canvas ref={canvasRef} width={170} height={170} className="mx-auto" />
    </div>
  );
};

interface PaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
  className?: string;
}

export const Pagination: React.FC<PaginationProps> = ({
  page,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [5, 10, 20, 50],
  itemLabel = "items",
  className,
}) => {
  if (totalItems <= 0) return null;

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  const pageNumbers: (number | "ellipsis")[] = [];
  if (totalPages <= 5) {
    for (let i = 1; i <= totalPages; i++) {
      pageNumbers.push(i);
    }
  } else {
    pageNumbers.push(1);
    if (safePage > 3) pageNumbers.push("ellipsis");
    const windowStart = Math.max(2, safePage - 1);
    const windowEnd = Math.min(totalPages - 1, safePage + 1);
    for (let i = windowStart; i <= windowEnd; i++) {
      pageNumbers.push(i);
    }
    if (safePage < totalPages - 2) pageNumbers.push("ellipsis");
    pageNumbers.push(totalPages);
  }

  return (
    <div
      className={cn(
        "flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-400",
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span>
          Showing{" "}
          <strong className="text-white">
            {start}–{end}
          </strong>{" "}
          of <strong className="text-white">{totalItems}</strong> {itemLabel}
        </span>

        {onPageSizeChange && (
          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
            <span>Rows:</span>
            <select
              aria-label={`Rows per page for ${itemLabel}`}
              value={pageSize}
              onChange={(e) => {
                onPageSizeChange(Number(e.target.value));
                onPageChange(1);
              }}
              className="rounded-lg bg-slate-950 border border-slate-800 px-2 py-1 text-xs text-white focus:border-[#14B8A6] focus:outline-none cursor-pointer"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-950 text-xs font-semibold text-slate-300 hover:border-slate-700 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Prev</span>
          </button>

          {pageNumbers.map((item, idx) =>
            item === "ellipsis" ? (
              <span key={`el_${idx}`} className="px-2 text-slate-500">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                onClick={() => onPageChange(item)}
                className={cn(
                  "min-w-[30px] h-7 px-2 rounded-lg text-xs font-bold transition cursor-pointer",
                  item === safePage
                    ? "bg-[#14B8A6] text-[#0F172A] shadow-sm"
                    : "border border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700 hover:text-white"
                )}
              >
                {item}
              </button>
            )
          )}

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-950 text-xs font-semibold text-slate-300 hover:border-slate-700 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
            aria-label="Next page"
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
