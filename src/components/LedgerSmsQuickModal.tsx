import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  MessageCircle,
  MessageSquare,
  Phone,
  Send,
  X
} from 'lucide-react';
import { openExternalUrl } from '../utils/openExternalUrl';
import { buildWhatsAppShareUrl, formatWhatsAppPhone } from '../utils/whatsappShare';
import {
  appendSmsDispatchHistory,
  formatSmsRecipient,
  shareCustomTextViaSms,
  SmsDeliveryStatus,
  SmsLedgerCategory
} from '../utils/smsShare';
import { normalizeSmsPhoneEntry } from '../utils/mobileContacts';

export interface LedgerSmsQuickModalProps {
  isOpen: boolean;
  title: string;
  recipientName: string;
  initialPhone?: string;
  ledgerCategory: SmsLedgerCategory;
  ledgerLabel: string;
  initialMessage: string;
  onClose: () => void;
}

export const LedgerSmsQuickModal: React.FC<LedgerSmsQuickModalProps> = ({
  isOpen,
  title,
  recipientName,
  initialPhone = '',
  ledgerCategory,
  ledgerLabel,
  initialMessage,
  onClose
}) => {
  const [phone, setPhone] = useState(initialPhone);
  const [message, setMessage] = useState(initialMessage);
  const [copied, setCopied] = useState(false);
  const [dispatchNotice, setDispatchNotice] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPhone(initialPhone);
      setMessage(initialMessage);
      setCopied(false);
      setDispatchNotice(null);
    }
  }, [isOpen, initialPhone, initialMessage]);

  const metrics = useMemo(() => {
    const text = message || '';
    const isUnicode = /[^\x00-\x7F]/.test(text);
    const limitPerSeg = isUnicode ? 70 : 160;
    const segments = text.length === 0 ? 0 : Math.ceil(text.length / limitPerSeg);
    return { chars: text.length, segments };
  }, [message]);

  if (!isOpen) return null;

  const handleSendSms = async () => {
    const trimmed = message.trim();
    if (!trimmed) return;
    const norm = normalizeSmsPhoneEntry(phone);
    const smsTarget = norm.smsTarget || formatSmsRecipient(norm.phoneDigits, phone);

    let deliveryStatus: SmsDeliveryStatus = 'sent';
    try {
      await shareCustomTextViaSms({
        message: trimmed,
        smsTarget
      });
    } catch {
      deliveryStatus = 'failed';
    }

    appendSmsDispatchHistory({
      recipientName: recipientName.trim() || 'Recipient',
      recipientPhone: smsTarget || phone.trim() || 'No Number (Selected in SMS App)',
      ledgerCategory,
      ledgerLabel,
      message: trimmed,
      deliveryStatus
    });

    setDispatchNotice(
      deliveryStatus === 'failed'
        ? 'Failed to open SMS app — logged as Failed in SMS History.'
        : smsTarget
        ? `Opened SMS app for ${recipientName} (${smsTarget}) & logged to SMS History.`
        : 'Opened SMS app & logged dispatch to SMS History.'
    );
  };

  const handleSendWhatsApp = async () => {
    const trimmed = message.trim();
    if (!trimmed) return;
    const phoneDigits = formatWhatsAppPhone(phone);
    const url = buildWhatsAppShareUrl(trimmed, phoneDigits);
    await openExternalUrl(url, 'whatsapp');
  };

  const handleCopy = async () => {
    if (!message.trim()) return;
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-3 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-lg bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl shadow-2xl overflow-hidden my-auto">
        <div className="px-4 py-3.5 border-b border-[var(--steel-line)] bg-[var(--panel-raised)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <MessageSquare size={17} className="text-[var(--yellow)] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[var(--text)] truncate">{title}</h3>
              <p className="text-[11px] text-[var(--text-dim)] truncate">
                {recipientName} · {ledgerLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close SMS composer"
            className="p-1.5 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-4 space-y-3.5">
          <div>
            <label className="block text-[11px] font-semibold text-[var(--text-dim)] mb-1">
              Recipient Mobile Number (Optional — pick in SMS app if blank)
            </label>
            <div className="relative">
              <Phone size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
              <input
                type="tel"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                placeholder="e.g. 0300-1234567 or +923001234567"
                className="w-full h-10 pl-8 pr-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-mono tabular-nums text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-[11px] font-semibold text-[var(--text-dim)]">
                SMS Message Preview (Editable)
              </label>
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-dim)]">
                {metrics.chars} chars · {metrics.segments} SMS
              </span>
            </div>
            <textarea
              rows={7}
              value={message}
              onChange={e => setMessage(e.target.value)}
              className="w-full p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] leading-relaxed focus:outline-none focus:border-[var(--yellow)]"
            />
          </div>

          {dispatchNotice && (
            <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              {dispatchNotice}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--steel-line)]">
            <button
              type="button"
              onClick={handleCopy}
              className="h-10 px-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text)] flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check size={14} className="text-emerald-500" /> : <ClipboardCopy size={14} />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSendWhatsApp}
                disabled={!message.trim()}
                className="h-10 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <MessageCircle size={14} />
                <span>WhatsApp</span>
              </button>
              <button
                type="button"
                onClick={handleSendSms}
                disabled={!message.trim()}
                className="h-10 px-4 rounded-lg bg-[var(--yellow)] hover:bg-amber-400 text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send size={14} />
                <span>Send via SMS</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
