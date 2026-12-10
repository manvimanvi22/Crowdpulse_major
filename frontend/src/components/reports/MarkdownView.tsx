import { Fragment, ReactNode } from "react";

/** Small renderer for the report's markdown (headings, lists, tables, bold). Text only, no raw HTML. */
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.length > 1 && part.startsWith("`") && part.endsWith("`"))
      return <code key={i} className="rounded bg-soft px-1 py-0.5 text-[0.9em]">{part.slice(1, -1)}</code>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
const BULLET = /^\s*([-*]|\d+\.)\s+/;

export function MarkdownView({ source }: { source: string }) {
  const lines = source.replace(/\r/g, "").split("\n");
  const out: ReactNode[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = line.match(/^(#{1,4})\s+(.*)$/);

    if (!line.trim()) continue;

    if (heading) {
      const size = heading[1].length === 1 ? "text-2xl" : heading[1].length === 2 ? "text-xl border-b border-line pb-1" : "text-base";
      out.push(<h3 key={i} className={`pt-3 font-display font-semibold text-ink ${size}`}>{inline(heading[2])}</h3>);
    } else if (line.trim().startsWith("|")) {
      const rows: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(lines[i++]);
      i--;
      const body = rows.filter((r) => !/^[\s|:-]+$/.test(r)).map(cells);
      out.push(
        <div key={i} className="overflow-x-auto rounded-lg border border-line">
          <table className="data-table">
            <thead><tr>{body[0]?.map((c, k) => <th key={k}>{inline(c)}</th>)}</tr></thead>
            <tbody>
              {body.slice(1).map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}
            </tbody>
          </table>
        </div>,
      );
    } else if (BULLET.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: string[] = [];
      while (i < lines.length && BULLET.test(lines[i])) items.push(lines[i++].replace(BULLET, ""));
      i--;
      const List = ordered ? "ol" : "ul";
      out.push(
        <List key={i} className={`space-y-1 pl-5 ${ordered ? "list-decimal" : "list-disc"}`}>
          {items.map((t, k) => <li key={k}>{inline(t)}</li>)}
        </List>,
      );
    } else if (/^---+$/.test(line.trim())) {
      out.push(<hr key={i} className="border-line" />);
    } else {
      out.push(<p key={i}>{inline(line.replace(/^>\s?/, ""))}</p>);
    }
  }

  return <article className="space-y-3 break-words text-sm leading-relaxed text-ink">{out}</article>;
}
