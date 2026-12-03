"use client";

import { useRef, useState } from "react";
import { Button, Field, Input, Notice } from "@/app/components/rd";
import { uploadAppUpdateApk } from "@/lib/admin/app-updates-client";
import { displayAdminError } from "@/lib/admin/error-messages";

export function AppVersionApkUpload({ onRegistered, blockedReason }: { onRegistered: (id: string) => Promise<void>; blockedReason?: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  async function upload() {
    if (!file || busy || blockedReason) return;
    if (!file.name.toLowerCase().endsWith(".apk") || file.size < 1 || file.size > 64 * 1024 * 1024) {
      setError("请选择不超过 64 MB 的 APK 文件。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const artifact = await uploadAppUpdateApk(file);
      await onRegistered(artifact);
      setFile(null);
      if (input.current) input.current.value = "";
    } catch (cause) {
      setError(displayAdminError(cause));
    } finally {
      setBusy(false);
    }
  }

  return <div className="rd-form-stack">
    <Field label="选择本地 APK" help="上传后校验 TEST 签名，并自动读取版本号与构建号。">
      {control => <Input {...control} ref={input} type="file" accept=".apk" disabled={busy || !!blockedReason}
        onChange={event => { setFile(event.target.files?.[0] ?? null); setError(""); }} />}
    </Field>
    <div className="av-actions">
      <Button variant="secondary" disabled={!file} disabledReason={blockedReason} loading={busy} onClick={() => void upload()}>上传并校验</Button>
    </div>
    {error && <Notice tone="danger" title={error} />}
  </div>;
}
