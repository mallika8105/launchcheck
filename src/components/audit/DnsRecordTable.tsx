import type { DnsRecord } from "./types";
import { CopyButton } from "../ui/CopyButton";

export function DnsRecordTable({ record }: { record: DnsRecord }) {
  return (
    <table className="mt-3 w-full overflow-hidden rounded-md border border-line text-left text-[12.5px]">
      <thead className="bg-canvas text-[11.5px] text-ink-2">
        <tr>
          <th className="w-20 px-3 py-1.5 font-medium">Type</th>
          <th className="w-48 px-3 py-1.5 font-medium">Name</th>
          <th className="px-3 py-1.5 font-medium">Value</th>
        </tr>
      </thead>
      <tbody>
        <tr className="border-t border-line align-top">
          <td className="px-3 py-2 font-mono font-medium">{record.type}</td>
          <td className="px-3 py-2"><span className="flex items-center gap-1 font-mono break-all">{record.host}<CopyButton value={record.host} label="Copy name" /></span></td>
          <td className="px-3 py-2"><span className="flex items-start gap-1 font-mono break-all">{record.value}<CopyButton value={record.value} label="Copy value" /></span></td>
        </tr>
      </tbody>
    </table>
  );
}
