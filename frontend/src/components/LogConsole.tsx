import { useEffect, useRef } from "react";

export interface LogLine {
  message: string;
  timestamp: string;
}

interface Props {
  lines: LogLine[];
  status: "idle" | "running" | "done" | "error";
}

export default function LogConsole({ lines, status }: Props) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [lines.length]);

  if (lines.length === 0 && status === "idle") return null;

  return (
    <div className="log-console" aria-live="polite">
      <div className="log-console-header">
        <span className={`status-dot status-${status}`} />
        <span className="log-console-title">Issuance log</span>
      </div>
      <div className="log-console-body">
        {lines.map((line, i) => (
          <div className="log-line" key={i}>
            <span className="log-time">{new Date(line.timestamp).toLocaleTimeString()}</span>
            <span className="log-message">{line.message}</span>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
