import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import EmojiPicker, { EmojiClickData, EmojiStyle } from 'emoji-picker-react';
import { useGameStore } from '../store/gameStore';
import { COLOR_TEXT } from '../utils/constants';

interface ChatOverlayProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

export default function ChatOverlay({ isOpen, onOpenChange }: ChatOverlayProps) {
  const { room, playerId, sendChatMessage } = useGameStore();
  const [message, setMessage] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [hasUnreadMessages, setHasUnreadMessages] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);
  const toggleButtonRef = useRef<HTMLButtonElement>(null);
  const emojiPickerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousMessageCountRef = useRef(0);
  const didInitializeMessagesRef = useRef(false);

  const messages = room?.chatMessages ?? [];
  const players = room?.players ?? [];
  const isChatDisabled = room?.config?.disableChat;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (!didInitializeMessagesRef.current) {
      previousMessageCountRef.current = messages.length;
      didInitializeMessagesRef.current = true;
      return;
    }

    if (messages.length > previousMessageCountRef.current) {
      const incomingMessages = messages.slice(previousMessageCountRef.current);
      const hasIncomingUnread = incomingMessages.some((entry) => entry.playerId !== playerId);
      if (hasIncomingUnread && !isOpen) {
        setHasUnreadMessages(true);
      }
    }

    previousMessageCountRef.current = messages.length;
  }, [isOpen, messages, playerId]);

  useEffect(() => {
    if (!room?.code) return;
    previousMessageCountRef.current = messages.length;
    didInitializeMessagesRef.current = true;
    setHasUnreadMessages(false);
    onOpenChange(false);
    setShowEmojiPicker(false);
  }, [room?.code, onOpenChange]);

  useEffect(() => {
    if (!isOpen) return;
    setHasUnreadMessages(false);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent | PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;

      if (chatRef.current?.contains(target)) return;
      if (toggleButtonRef.current?.contains(target)) return;
      if (emojiPickerRef.current?.contains(target)) return;

      onOpenChange(false);
      setShowEmojiPicker(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [isOpen, onOpenChange]);

  const handleSend = () => {
    if (!message.trim() || isChatDisabled) return;
    sendChatMessage(message.trim());
    setMessage('');
    setShowEmojiPicker(false);
    inputRef.current?.focus();
  };

  const handleEmojiClick = (emojiData: EmojiClickData) => {
    setMessage((prev) => prev + emojiData.emoji);
    setShowEmojiPicker(false);
    inputRef.current?.focus();
  };

  if (isChatDisabled) return null;

  return (
    <>
      <motion.button
        ref={toggleButtonRef}
        onClick={() => {
          onOpenChange(!isOpen);
          setHasUnreadMessages(false);
        }}
        whileHover={{ scale: 1.08 }}
        whileTap={{ scale: 0.92 }}
        className="chat-overlay-trigger relative w-14 h-14 theme-btn-primary rounded-full flex items-center justify-center"
        aria-label="Open chat"
      >
        {hasUnreadMessages && (
          <span
            className="absolute left-1 top-1 h-3.5 w-3.5 rounded-full border-2"
            style={{
              background: '#d63f3f',
              borderColor: 'var(--panel-strong)',
            }}
          />
        )}
        <svg
          viewBox="0 0 24 24"
          className="w-7 h-7"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M7 18.5L3.5 20l1.2-3.4A8 8 0 1 1 20 12" />
          <path d="M8 10h8" />
          <path d="M8 14h5" />
        </svg>
      </motion.button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            ref={chatRef}
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.96 }}
            className="chat-overlay-panel theme-panel rounded-[26px] flex flex-col"
          >
            <div
              className="flex items-center justify-between p-3 rounded-t-[26px]"
              style={{
                borderBottom: '1px solid var(--border-soft)',
                background: 'linear-gradient(135deg, var(--primary) 0%, var(--primary-strong) 100%)',
                color: 'var(--text-inverse)',
              }}
            >
              <span className="font-semibold">Chat</span>
              <button onClick={() => onOpenChange(false)} className="text-xl leading-none">x</button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {messages.map((msg, idx) => {
                const player = players.find((candidate) => candidate.id === msg.playerId);
                const isMe = msg.playerId === playerId;

                return (
                  <motion.div
                    key={idx}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className="max-w-[70%] rounded-2xl p-2"
                      style={{
                        background: isMe
                          ? 'color-mix(in srgb, var(--primary) 18%, var(--panel-strong))'
                          : 'color-mix(in srgb, var(--panel-muted) 86%, white 14%)',
                      }}
                    >
                      <div className={`text-xs font-semibold mb-1 ${player ? COLOR_TEXT[player.color] : 'theme-subtle'}`}>
                        {player?.name ?? 'Unknown'}
                      </div>
                      <div className="text-sm break-words" style={{ color: 'var(--text-primary)' }}>
                        {msg.message}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            <div className="p-3 relative" style={{ borderTop: '1px solid var(--border-soft)' }}>
              {showEmojiPicker && (
                <div ref={emojiPickerRef} className="absolute bottom-16 right-0 z-50" style={{ pointerEvents: 'auto' }}>
                  <EmojiPicker
                    onEmojiClick={handleEmojiClick}
                    width={300}
                    height={350}
                    emojiStyle={EmojiStyle.NATIVE}
                  />
                </div>
              )}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                  className="w-12 h-12 shrink-0 rounded-2xl theme-btn-muted text-sm font-semibold"
                >
                  :)
                </button>
                <input
                  ref={inputRef}
                  type="text"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                  placeholder="Type a message..."
                  className="flex-1 min-w-0 px-3 py-2 rounded-2xl theme-input"
                  maxLength={200}
                />
                <button
                  onClick={handleSend}
                  disabled={!message.trim()}
                  className="h-12 px-5 shrink-0 rounded-2xl theme-btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Send
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
