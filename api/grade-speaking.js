export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Thiếu GROQ_API_KEY trên Vercel' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const { audioBase64, mimeType = 'audio/webm', question = '', transcriptContext = '' } = body;

    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'Missing audioBase64' });
    }

    const cleanBase64 = audioBase64.includes(',') ? audioBase64.split(',').pop() : audioBase64;
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (!buffer.length) {
      return res.status(400).json({ error: 'Empty audio data' });
    }

    const cleanMime = String(mimeType || 'audio/webm').split(';')[0].trim();
    const extMap = {
      'audio/webm': 'webm',
      'audio/mp4': 'm4a',
      'audio/x-m4a': 'm4a',
      'audio/mpeg': 'mp3',
      'audio/mp3': 'mp3',
      'audio/wav': 'wav',
      'audio/ogg': 'ogg'
    };
    const ext = extMap[cleanMime] || 'webm';
    const audioBlob = new Blob([buffer], { type: cleanMime });

    const formData = new FormData();
    formData.append('file', audioBlob, `answer.${ext}`);
    formData.append('model', 'whisper-large-v3-turbo');
    formData.append('language', 'en');

    const sttRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: formData
    });

    if (!sttRes.ok) {
      const errText = await sttRes.text();
      return res.status(502).json({ error: `Whisper error (${sttRes.status}): ${errText}` });
    }

    const sttData = await sttRes.json();
    const transcript = (sttData.text || '').trim();

    if (!transcript) {
      return res.status(200).json({
        score: '0.0',
        transcript: '(Không nghe rõ nội dung)',
        feedback: 'Chưa nhận diện được câu trả lời rõ ràng, em hãy nói to và rõ hơn nhé.'
      });
    }

    const systemPrompt = [
      'Bạn là giáo viên tiếng Anh chấm bài nói (Speaking Q&A) của học viên.',
      'Chấm điểm trên thang 0 đến 10 (1 chữ số thập phân, ví dụ 8.5) dựa trên mức độ trả lời đúng trọng tâm câu hỏi, ngữ pháp và từ vựng.',
      'Trả về DUY NHẤT JSON hợp lệ dạng {"score": 8.5, "feedback": "..."} với feedback ngắn gọn bằng tiếng Việt (1-2 câu).'
    ].join(' ');

    const userPrompt = [
      `Câu hỏi: ${question || '(Không có)'}`,
      transcriptContext ? `Ngữ cảnh bài nghe:\n${transcriptContext}` : '',
      `Câu trả lời của học viên (gỡ băng): "${transcript}"`
    ].filter(Boolean).join('\n\n');

    const chatRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-20b',
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ]
      })
    });

    if (!chatRes.ok) {
      const errText = await chatRes.text();
      return res.status(502).json({ error: `Grading error (${chatRes.status}): ${errText}` });
    }

    const chatData = await chatRes.json();
    const rawContent = chatData?.choices?.[0]?.message?.content || '{}';
    let parsed = {};
    try {
      parsed = JSON.parse(rawContent);
    } catch (_) {
      const numMatch = rawContent.match(/(\d+(?:\.\d+)?)/);
      parsed = { score: numMatch ? Number(numMatch[1]) : 5.0, feedback: rawContent };
    }

    const rawScore = Number(parsed.score);
    const clamped = Number.isFinite(rawScore) ? Math.min(10, Math.max(0, rawScore)) : 5.0;
    const score = clamped.toFixed(1);
    const feedback = String(parsed.feedback || 'Đã hoàn thành câu trả lời.').trim();

    return res.status(200).json({ score, transcript, feedback });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Internal server error' });
  }
}
