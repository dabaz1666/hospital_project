import { useEffect, useState } from "react";
import { getChatMessages, sendChatMessage } from "../api";

export default function ChatSection({ visitRequestId, currentUserId }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  async function loadMessages(showLoader = false) {
    if (!visitRequestId) return;
    if (showLoader) setLoading(true);
    try {
      const data = await getChatMessages(visitRequestId);
      setMessages(Array.isArray(data) ? data : data.messages || []);
      setError("");
    } catch (err) {
      setError(err.message || "שגיאה בטעינת השיחה");
    } finally {
      if (showLoader) setLoading(false);
    }
  }

  useEffect(() => {
    loadMessages(true);
    const interval = setInterval(() => {
      loadMessages(false);
    }, 3000);
    return () => clearInterval(interval);
  }, [visitRequestId]);

  async function handleSend(e) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setSending(true);
    setError("");
    try {
      const created = await sendChatMessage(visitRequestId, {
        sender_id: currentUserId,
        content: trimmed,
      });
      setMessages((prev) => [
        ...prev,
        created && created.id
          ? created
          : {
              id: Date.now(),
              sender_id: currentUserId,
              content: trimmed,
              created_at: new Date().toISOString(),
            },
      ]);
      setText("");
    } catch (err) {
      setError(err.message || "לא ניתן לשלוח את ההודעה כרגע");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="chat-section" dir="rtl">
      <h3>צ'אט בזמן אמת</h3>

      {loading && <p className="chat-status">טוען הודעות...</p>}
      {error && <p className="chat-error">{error}</p>}

      <div className="chat-messages">
        {!loading && messages.length === 0 && (
          <p className="chat-empty">אין עדיין הודעות בשיחה זו.</p>
        )}

        {messages.map((msg) => {
          const isMine = msg.sender_id === currentUserId;
          return (
            <div
              key={msg.id}
              className={`chat-bubble ${isMine ? "mine" : "other"}`}
            >
              <div className="chat-meta">
                <span>{isMine ? "אני" : msg.sender_id || "משתתף"}</span>
                {msg.created_at && (
                  <span>
                    {new Date(msg.created_at).toLocaleTimeString("he-IL", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                )}
              </div>
              <p className="chat-content">{msg.content}</p>
            </div>
          );
        })}
      </div>

      <form className="chat-form" onSubmit={handleSend}>
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="כתוב הודעה..."
          disabled={sending}
        />
        <button type="submit" disabled={sending || !text.trim()}>
          {sending ? "שולח..." : "שלח"}
        </button>
      </form>
    </section>
  );
}