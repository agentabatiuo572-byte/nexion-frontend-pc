"use client";
import { useEffect, useState, type RefObject } from 'react';
import { trackH4RestoredAsset, type H4UploadTarget } from "@/lib/admin/h4-mutations";
import { refreshAdminMediaPreviewUrl } from '@/lib/admin/media-client';
import { BusinessFormBlock } from '../design-kit';
import { Button, ReadError, Summary, useRead, useUploadRestore, type UploadRestoreMemory } from './h4-promotion-ui';

export function PromotionBannerPreview({ assetId }: { assetId: string | null | undefined }) {
    const preview = useRead(() => assetId ? refreshAdminMediaPreviewUrl(assetId) : Promise.resolve(null), [assetId]);
    const [imageFailed, setImageFailed] = useState(false);
    useEffect(() => { setImageFailed(false); }, [assetId]);
    const src = preview.data?.assetId === assetId ? preview.data?.previewUrl : null;
    const retry = () => { setImageFailed(false); preview.reload(); };
    return assetId ? preview.loading ? <p role="status">正在加载宣传图…</p> : preview.error || imageFailed ? <ReadError target="活动宣传图" error={preview.error || new Error('图片暂时无法显示，请重试。')} retry={retry}/> : src ? <img key={assetId} src={src} alt="当前活动宣传图" onError={() => setImageFailed(true)} style={{ display: 'block', maxWidth: '100%', maxHeight: 220, objectFit: 'contain', marginTop: 12 }}/> : <Button onClick={retry}>读取宣传图</Button> : null;
}

export function PromotionBanner({ assetId, readOnly, onChange, upload, onUpload, target, memory }: {
    target: H4UploadTarget;
    memory: RefObject<UploadRestoreMemory>;
    assetId: string | null | undefined;
    readOnly: boolean;
    onChange: (assetId: string | null) => void;
    /** 最近一次上传的状态；有没处理完的上传时，权限重读期间也不收起这个字段，免得图片和出路一起没了。 */
    upload: 'uploading' | 'failed' | 'unknown' | undefined;
    onUpload: (state: 'uploading' | 'failed' | 'unknown' | undefined) => void;
}) {
    const restore = useUploadRestore(target, !readOnly, onChange, memory);
    useEffect(() => { trackH4RestoredAsset(memory.current.handled, assetId); }, [assetId]);
    if (readOnly && !upload) {
        return <div className="form-section">
            <Summary rows={[['活动宣传图', assetId ? '已设置' : '未设置（仅展示活动文字）']]}/>
            <PromotionBannerPreview assetId={assetId}/>
        </div>;
    }
    return <div className="form-section">
        <fieldset disabled={readOnly}><BusinessFormBlock key={restore.version} spec={{ kind: 'multi-field', title: '活动宣传图', fields: [{ key: 'bannerAssetId', label: assetId ? '替换宣传图' : '上传宣传图', inputKind: 'asset-upload', required: false, wide: true, uploadDomain: 'growth', uploadUsage: 'promotion-banner', uploadTarget: target, accept: 'image/jpeg,image/png', help: 'JPEG 或 PNG，最大 10 MB。未设置图片时仅展示活动文字。' }] }} value={{ bannerAssetId: assetId || '' }} onChange={value => { if (!readOnly) onChange(value.bannerAssetId || null); }} onUploadStateChange={(_, state, outcomeUnknown) => { restore.onUploadState(state, outcomeUnknown); onUpload(outcomeUnknown ? 'unknown' : state); }}/></fieldset>
        <PromotionBannerPreview assetId={assetId}/>
    </div>;
}
