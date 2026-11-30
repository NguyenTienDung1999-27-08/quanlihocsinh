function pickExtension(mimeType) {
  const m = String(mimeType || '').toLowerCase();
  if (m.includes('mp4') || m.includes('m4a')) return 'm4a';
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('wav')) return 'wav';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  return 'webm';
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Thiếu cấu hình GROQ_API_KEY trên server.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const { audioBase64, mimeType, question, transcriptContext } = body;
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'Thiếu dữ liệu audioBase64.' });
    }

    const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
    const audioBuffer = Buffer.from(cleanBase64, 'base64');
    if (!audioBuffer.length) {
      return res.status(400).json({ error: 'File ghi âm rỗng.' });
    }

    const safeMime = (mimeType || 'audio/webm').split(';')[0].trim();
    const ext = pickExtension(safeMime);
    const formData = new FormData();
    formData.append('file', new Blob([audioBuffer], { type: safeMime }), `answer.${ext}`);
    formData.append('model', 'whisper-large-v3-turbo');
    formData.append('language', 'en');

    const sttRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: formData
    });
    if (!sttRes.ok) {
      const errText = await sttRes.text();
      return res.status(sttRes.status).json({ error: `Groq Whisper error: ${errText}` });
    }
    const sttData = await sttRes.json();
    const transcript = String(sttData?.text || '').trim();

    if (!transcript) {
      return res.status(200).json({
        score: '0.0',
        transcript: '(Không nghe rõ nội dung)',
        feedback: 'Không nhận diện được lời nói trong bản ghi âm. Em hãy thử nói to và rõ hơn nhé.'
      });
    }

    const systemPrompt = [
      'Bạn là giáo viên tiếng Anh chấm bài nói (Speaking Q&A) của học viên.',
      'Hãy chấm điểm trên thang 0 đến 10 (số thập phân 1 chữ số, ví dụ 8.5) và viết nhận xét ngắn gọn (1-2 câu) bằng tiếng Việt.',
      'Đánh giá dựa trên mức độ trả lời đúng trọng tâm câu hỏi, ngữ pháp và từ vựng liên quan tới ngữ cảnh bài nghe.',
      'Luôn trả về JSON hợp lệ dạng: {"score": 8.5, "feedback": "..."}'
    ].join(' ');

    const userPrompt = [
      `Câu hỏi: ${question || '(Không có)'}`,
      `Ngữ cảnh bài nghe (Transcript): ${transcriptContext || '(Không có)'}`,
      `Câu trả lời học viên nói được: "${transcript}"`
    ].join('\n');

    const chatRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-20b',
        response_format: { type: 'json_object' },
        temperature: 0.3,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ]
      })
    });

    if (!chatRes.ok) {
      const errText = await chatRes.text();
      return res.status(chatRes.status).json({ error: `Groq Chat error: ${errText}` });
    }

    const chatData = await chatRes.json();
    const rawContent = chatData?.choices?.[0]?.message?.content || '{}';
    let parsed = {};
    try {
      parsed = JSON.parse(rawContent);
    } catch (_) {
      parsed = { score: 7.0, feedback: rawContent };
    }

    const numScore = Number(parsed.score);
    const clampedScore = Number.isFinite(numScore) ? Math.min(10, Math.max(0, numScore)) : 0;
    const score = clampedScore.toFixed(1);
    const feedback = String(parsed.feedback || 'Đã chấm điểm câu trả lời.').trim();

    return res.status(200).json({ score, transcript, feedback });
  } catch (err) {
    console.error('grade-speaking error:', err);
    return res.status(500).json({ error: err?.message || 'Lỗi xử lý chấm điểm Speaking.' });
  }
};
