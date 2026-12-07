"use client";

import {
  AnimatePresence,
  motion,
  useReducedMotion,
} from "motion/react";
import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { getQuoteStatusLabel } from "./format";
import { Icon, type IconName } from "./icons";
import type { MarketRate } from "./types";

type ButtonVariant = "primary" | "secondary" | "quiet" | "icon";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  icon?: IconName;
  iconPosition?: "start" | "end";
}

export function Button({
  variant = "secondary",
  icon,
  iconPosition = "start",
  className = "",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      className={`button button--${variant} ${className}`.trim()}
      {...props}
    >
      {icon && iconPosition === "start" ? <Icon name={icon} size={16} /> : null}
      {children}
      {icon && iconPosition === "end" ? <Icon name={icon} size={16} /> : null}
    </button>
  );
}

export function AnimatedValue({
  value,
  className = "",
}: {
  value: string;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <span className={`animated-value ${className}`.trim()} aria-label={value}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={value}
          initial={reduceMotion ? false : { opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
          transition={{ duration: reduceMotion ? 0 : 0.18, ease: "easeOut" }}
          aria-hidden="true"
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export function ChangeIndicator({
  value,
  compact = false,
}: {
  value: string | null;
  compact?: boolean;
}) {
  if (value === null) {
    return (
      <span className={`change-indicator change-indicator--neutral ${compact ? "is-compact" : ""}`}>
        <span className="change-indicator__mark">—</span>
        <span>{compact ? "No 24h baseline" : "24h change unavailable"}</span>
      </span>
    );
  }
  const change = Number(value);
  if (!Number.isFinite(change)) {
    return (
      <span className="change-indicator change-indicator--neutral">
        <span className="change-indicator__mark">—</span>
        <span>Change unavailable</span>
      </span>
    );
  }

  const direction = change > 0 ? "positive" : change < 0 ? "negative" : "neutral";
  const label = `${change > 0 ? "+" : ""}${new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 2,
  }).format(change)}%`;
  const icon = direction === "positive"
    ? "arrow-up-right"
    : direction === "negative"
      ? "arrow-down-right"
      : undefined;

  return (
    <span className={`change-indicator change-indicator--${direction} ${compact ? "is-compact" : ""}`}>
      {icon ? <Icon name={icon} size={14} /> : <span className="change-indicator__mark">—</span>}
      <span>{label}</span>
    </span>
  );
}

export function QuoteStatus({ rate }: { rate: MarketRate }) {
  const label = getQuoteStatusLabel(rate);
  const tone = rate.status.isStale || rate.status.data === "stale"
    ? "delayed"
    : rate.status.isEstimate || rate.status.data === "estimated"
      ? "estimate"
      : rate.status.data === "unavailable"
        ? "unavailable"
        : "live";
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}

export function StatusBadge({
  tone,
  children,
}: {
  tone: "live" | "delayed" | "estimate" | "unavailable" | "healthy" | "degraded" | "failed" | "unknown";
  children: ReactNode;
}) {
  return (
    <span className={`status-badge status-badge--${tone}`}>
      <span className="status-badge__dot" aria-hidden="true" />
      {children}
    </span>
  );
}

export function LiveIndicator({
  label,
  tone = "live",
}: {
  label: string;
  tone?: "live" | "delayed" | "idle" | "failed";
}) {
  return (
    <span className={`live-indicator live-indicator--${tone}`}>
      <span className="live-indicator__dot" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function Tooltip({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <span className="tooltip">
      <span className="tooltip__trigger" tabIndex={0} aria-describedby={id}>
        {children}
      </span>
      <span id={id} role="tooltip" className="tooltip__content">
        {label}
      </span>
    </span>
  );
}

export function Skeleton({
  className = "",
}: {
  className?: string;
}) {
  return <span className={`skeleton ${className}`.trim()} aria-hidden="true" />;
}

export function LoadingState({
  label = "Loading market data",
  rows = 4,
}: {
  label?: string;
  rows?: number;
}) {
  return (
    <div className="loading-state" role="status" aria-label={label}>
      <div className="loading-state__head">
        <Skeleton className="skeleton--heading" />
        <Skeleton className="skeleton--action" />
      </div>
      {Array.from({ length: rows }, (_, index) => (
        <div className="loading-state__row" key={index}>
          <Skeleton className="skeleton--avatar" />
          <div className="loading-state__copy">
            <Skeleton className="skeleton--line" />
            <Skeleton className="skeleton--short" />
          </div>
          <Skeleton className="skeleton--value" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon = "database",
  title,
  description,
  action,
}: {
  icon?: IconName;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon"><Icon name={icon} size={20} /></span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action ? <div className="empty-state__action">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = "Market data is unavailable",
  description,
  action,
}: {
  title?: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="error-state" role="alert">
      <span className="error-state__icon"><Icon name="info" size={18} /></span>
      <div className="error-state__copy">
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
      {action ? <div className="error-state__action">{action}</div> : null}
    </div>
  );
}

export function Toast({
  message,
  tone = "success",
  onDismiss,
}: {
  message: string;
  tone?: "success" | "warning" | "error";
  onDismiss: () => void;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      className={`toast toast--${tone}`}
      role={tone === "error" ? "alert" : "status"}
      initial={reduceMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduceMotion ? undefined : { opacity: 0, y: 8, scale: 0.98 }}
      transition={{ duration: reduceMotion ? 0 : 0.2 }}
    >
      <span className="toast__icon">
        <Icon name={tone === "success" ? "check" : "info"} size={16} />
      </span>
      <span>{message}</span>
      <button
        className="icon-button toast__close"
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
      >
        <Icon name="close" size={15} />
      </button>
    </motion.div>
  );
}

interface OverlayProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}

function useOverlayFocus(
  open: boolean,
  onClose: MutableRefObject<() => void>,
  ref: React.RefObject<HTMLDivElement | null>,
) {
  useEffect(() => {
    if (!open) {
      return;
    }
    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const panel = ref.current;
    const focusable = panel?.querySelector<HTMLElement>(
      'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
    );
    (focusable ?? panel)?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose.current();
        return;
      }
      if (event.key !== "Tab" || !panel) {
        return;
      }
      const items = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (items.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (document.activeElement === panel) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus();
    };
  }, [open, onClose, ref]);
}

function Overlay({
  open,
  onClose,
  title,
  children,
  variant,
}: OverlayProps & { variant: "modal" | "drawer" }) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  const reduceMotion = useReducedMotion();
  useOverlayFocus(open, onCloseRef, panelRef);
  const isDrawer = variant === "drawer";

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className={`overlay overlay--${variant}`}
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduceMotion ? undefined : { opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.18 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              onClose();
            }
          }}
        >
          <motion.div
            ref={panelRef}
            className={`overlay__panel overlay__panel--${variant}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            initial={
              reduceMotion
                ? false
                : isDrawer
                  ? { x: "100%" }
                  : { y: 10, scale: 0.98 }
            }
            animate={isDrawer ? { x: 0 } : { y: 0, scale: 1 }}
            exit={
              reduceMotion
                ? undefined
                : isDrawer
                  ? { x: "100%" }
                  : { y: 8, scale: 0.98 }
            }
            transition={{ duration: reduceMotion ? 0 : 0.2, ease: "easeOut" }}
          >
            <div className="overlay__header">
              <h2 id={titleId}>{title}</h2>
              <button
                type="button"
                className="icon-button"
                aria-label={`Close ${title.toLowerCase()}`}
                onClick={onClose}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <div className="overlay__body">{children}</div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export function Modal(props: OverlayProps) {
  return <Overlay {...props} variant="modal" />;
}

export function Drawer(props: OverlayProps) {
  return <Overlay {...props} variant="drawer" />;
}
