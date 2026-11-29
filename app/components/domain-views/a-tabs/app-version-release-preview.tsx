"use client";

import { useEffect, useRef, useState } from "react";
import { PackageCheck } from "lucide-react";
import { Button, Fact, Facts, Field, Input, Modal, Notice, Segments, Steps, Textarea } from "@/app/components/rd";
import { languages, platforms, type Language, type Platform } from "@/lib/admin/app-updates-client";
import { fetchPlatformExperienceConfig } from "@/lib/admin/platform-experience-client";
import { languageOptions } from "./app-version-command";

const exampleApk = { name: "UVEL-1.0.1-release.apk", version: "1.0.1", build: "2026113001" };
const labels = ["提交审批", "模拟审批通过", "发布并推送", "演示已发布"];

export function AppVersionReleasePreview({ platform, onClose }: { platform: Platform; onClose: () => void }) {
  const android = platform === "android";
  const [stage, setStage] = useState(0);
  const [fileName, setFileName] = useState("");
  const [example, setExample] = useState(false);
  const [version, setVersion] = useState("1.0.1");
  const [build, setBuild] = useState("2026113001");
  const [iosUrl, setIosUrl] = useState("");
  const [iosSource, setIosSource] = useState<"loading" | "ready" | "paused" | "missing" | "error">("loading");
  const [language, setLanguage] = useState<Language>("vi");
  const [notes, setNotes] = useState({ vi: "", en: "", zh: "" });
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const locked = stage > 0;

  useEffect(() => {
    if (android) return;
    let active = true;
    void fetchPlatformExperienceConfig().then(config => {
      if (!active) return;
      const { iosUrl: url, source } = config.appDownload;
      setIosUrl(url ?? "");
      setIosSource(!url ? "missing" : source === "official" ? "ready" : "paused");
    }).catch(() => {
      if (active) setIosSource("error");
    });
    return () => { active = false; };
  }, [android]);

  function advance() {
    if (stage === 0 && !android && (!version.trim() || !/^[1-9]\d{0,9}$/.test(build) || Number(build) > 2147483647)) {
      setError("请填写版本号和有效的 IPA 构建号。");
      return;
    }
    setError("");
    if (stage === 2) setConfirming(true);
    else setStage(stage + 1);
  }

  return <Modal className="av-editor" title={platforms[platform] + " · 发版流程预览"} icon={PackageCheck}
    onClose={onClose} footer={<>
      <Button onClick={confirming ? () => setConfirming(false) : onClose}>{confirming ? "返回预览" : "关闭预览"}</Button>
      <Button variant="primary" disabled={stage === 3 || (android && !example)}
        onClick={confirming ? () => { setStage(3); setConfirming(false); } : advance}>
        {confirming ? "确认模拟发布" : labels[stage]}
      </Button>
    </>}>
    <div className="rd-form-stack">
      <Notice tone="progress" title="流程预览">此处的 APK 选择、审批和发布仅用于演示。正式上传与系统推送需要后端接入。</Notice>
      {android ? <>
        <Field label="选择本地 APK" help="本地文件只显示文件名。使用示例包可体验校验通过后的步骤。">
          {control => <Input {...control} ref={fileInput} type="file" accept=".apk" disabled={locked} onChange={event => {
            const file = event.target.files?.[0];
            setExample(false);
            setFileName(file?.name ?? "");
            setError(file && !file.name.toLowerCase().endsWith(".apk") ? "请选择 .apk 文件。" : "");
          }} />}
        </Field>
        <div className="av-actions"><Button size="sm" disabled={locked} onClick={() => {
          if (fileInput.current) fileInput.current.value = "";
          setExample(true); setFileName(exampleApk.name); setError("");
        }}>使用示例 APK</Button></div>
        <Facts><Fact k="APK 文件">{fileName || "等待选择"}</Fact>
          <Fact k="版本号 · 从 APK 读取">{example ? exampleApk.version : "等待服务端校验"}</Fact>
          <Fact k="构建号 · 从 APK 读取">{example ? exampleApk.build : "—"}</Fact></Facts>
      </> : <>
        <Facts><Fact k="已配置的官方 iOS 安装地址">
          {iosSource === "ready" || iosSource === "paused"
            ? <>{iosUrl}{iosSource === "paused" && <span className="rd-note">（已保存，官方下载暂不提供）</span>}</>
            : { loading: "正在读取…", missing: "当前未配置", error: "读取失败" }[iosSource]}
        </Fact></Facts>
        <div className="rd-form-grid" data-cols="2">
          <Field label="新版本号" required>{control =>
            <Input {...control} maxLength={48} value={version} readOnly={locked} onChange={event => setVersion(event.target.value)} />}</Field>
          <Field label="超级签 IPA 的实际构建号" required>{control =>
            <Input {...control} inputMode="numeric" maxLength={10} value={build} readOnly={locked} onChange={event => setBuild(event.target.value)} />}</Field>
        </div>
      </>}
      <Segments label="预览语言" value={language} items={languageOptions} onChange={setLanguage} />
      <Field label={"更新说明 · " + languages[language]}>{control =>
        <Textarea {...control} rows={3} maxLength={1000} value={notes[language]} readOnly={locked}
          onChange={event => setNotes({ ...notes, [language]: event.target.value })} />}</Field>
      <Steps label="发版流程" items={["准备草稿", "独立审批", "发布并推送"].map((label, index) =>
        ({ label, state: index < stage ? "done" : index === stage ? "current" : "todo" }))} />
      {error && <Notice tone="danger" title={error} />}
      {confirming && <Notice tone="warn" title="模拟发布并推送">
        计划通知对应平台允许通知且低于目标构建号的设备，同一账号、平台和构建号只通知一次。
      </Notice>}
      {stage === 3 && <Notice tone="ok" title="模拟发布流程完成">版本策略和设备通知未发生变更。</Notice>}
    </div>
  </Modal>;
}
