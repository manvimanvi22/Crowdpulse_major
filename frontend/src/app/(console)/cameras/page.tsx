"use client";

import { useState } from "react";
import { useConsole } from "@/components/console/ConsoleProvider";
import { Empty } from "@/components/console/ui";
import { Icon } from "@/components/console/icons";
import styles from "./cameras.module.css";

// Hide a password in an address like rtsp://user:pass@host so it is not shown on screen.
function hidePassword(url: string) {
  return url.replace(/(:\/\/[^:/@\s]+):[^@/\s]+@/, "$1:••••@");
}

function CopyButton({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1400);
    } catch {
      /* clipboard not allowed here; nothing to do */
    }
  }
  return (
    <button type="button" onClick={copy} className={styles.copy} aria-label={done ? "Copied" : "Copy stream address"} title={done ? "Copied" : "Copy stream address"}>
      <Icon name={done ? "check" : "copy"} size={14} />
    </button>
  );
}

type Cam = { id: string | number; code: string; is_active: boolean; edge_node_id: string | number; fps: number; stream_url: string };

function CamCard({ c, i }: { c: Cam; i: number }) {
  const [open, setOpen] = useState(false);
  const panelId = `cam-details-${c.id}`;
  return (
    <li className={styles.card}>
      <div className={`${styles.view} ${c.is_active ? "" : styles.viewOff}`}>
        <div className={styles.scan} style={{ animationDelay: `${-1.5 * i}s` }} />
        <i className={`${styles.cn} ${styles.a}`} />
        <i className={`${styles.cn} ${styles.b}`} />
        <i className={`${styles.cn} ${styles.d}`} />
        <i className={`${styles.cn} ${styles.e}`} />
        <div className={styles.icon}><Icon name="camera" size={36} /></div>
        <div className={styles.status}>
          <span className={`${styles.dot} ${c.is_active ? "" : styles.dotOff}`} />
          {c.is_active ? "ACTIVE" : "INACTIVE"}
        </div>
      </div>
      <div className={styles.body}>
        <div className={styles.row}>
          <h2 className={styles.name}>{c.code}</h2>
          <span className={`${styles.fps} ${c.is_active ? "" : styles.fpsOff}`}>{c.fps} fps</span>
        </div>
        <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((o) => !o)}>
          <span>{open ? "Hide details" : "Details"}</span>
          <span className={styles.chev}><Icon name="chevron" size={16} /></span>
        </button>
        <div className={`${styles.more} ${open ? styles.moreOpen : ""}`} id={panelId} aria-hidden={!open}>
          <div>
            <dl className={styles.dl}>
              <dt>Status</dt><dd>{c.is_active ? "Active" : "Inactive"}</dd>
              <dt>Edge node</dt><dd>{c.edge_node_id}</dd>
              <dt>Frame rate</dt><dd>{c.fps} fps</dd>
              <dt>Stream</dt>
              <dd className={styles.stream}>
                <span title={hidePassword(c.stream_url)}>{hidePassword(c.stream_url)}</span>
                <CopyButton value={c.stream_url} />
              </dd>
            </dl>
          </div>
        </div>
      </div>
    </li>
  );
}

export default function CamerasPage() {
  const { venue, loading } = useConsole();
  const cams = venue?.cameras || [];
  const active = cams.filter((c) => c.is_active).length;
  return (
    <div className="space-y-4">
      {cams.length > 0 && (
        <p className="text-sm text-mist">
          {active} of {cams.length} cameras active. Live video is not shown here, only each camera&rsquo;s stream settings.
        </p>
      )}
      {loading && !venue ? (
        <div className="panel"><Empty title="Loading cameras…" /></div>
      ) : cams.length ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {cams.map((c, i) => (
            <CamCard key={c.id} c={c} i={i} />
          ))}
        </ul>
      ) : (
        <div className="panel">
          <Empty title="No cameras registered">Cameras added to this venue are listed here with their status and stream settings.</Empty>
        </div>
      )}
    </div>
  );
}
