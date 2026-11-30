const GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-3-flash-preview'];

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

  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return res.status(500).json({ error: 'Thiếu GEMINI_API_KEY trên Vercel' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const { audioBase64, mimeType, question, transcriptContext } = body;
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'Thiếu dữ liệu audioBase64.' });
    }

    const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
    if (!cleanBase64) {
      return res.status(400).json({ error: 'File ghi âm rỗng.' });
    }
    const cleanMime = (mimeType || 'audio/webm').split(';')[0].trim();

    const prompt = [
      'Bạn là giáo viên tiếng Anh chấm bài nói cho học sinh Việt Nam. Hãy NGHE TRỰC TIẾP file ghi âm giọng nói của học sinh đính kèm, đối chiếu với Full Sub Audio và Câu hỏi bên dưới.',
      `Full Sub Audio: ${transcriptContext || '(Không có)'}`,
      `Câu hỏi: ${question || '(Không có)'}`,
      '',
      'Quy tắc chấm công tâm:',
      '- Nếu học sinh trả lời đúng ý chính dù sai nhẹ ngữ pháp vẫn cho điểm khá (7.0–8.5) và chỉ gợi ý chỉnh nhẹ.',
      '- Nếu học sinh chỉ đọc lại câu hỏi, im lặng hoặc trả lời lạc đề thì chấm 0–2.0.',
      '',
      'Bắt buộc trả về JSON hợp lệ với đúng 6 trường sau:',
      '{',
      '  "score": number (thang 0 đến 10, ví dụ 8.5),',
      '  "transcript": string (gỡ băng chính xác những gì học sinh đã nói bằng tiếng Anh),',
      '  "contentFeedback": string (nhận xét ý đúng/thiếu so với Full Sub & câu hỏi, 1 câu tiếng Việt),',
      '  "grammarFeedback": string (nhận xét ngữ pháp/từ vựng hoặc ghi "Ổn, chỉ cần chỉnh nhẹ...", 1 câu tiếng Việt),',
      '  "pronunciationFeedback": string (nghe trực tiếp từ audio để nhận xét ngữ điệu lên xuống giọng, trọng âm, nối âm, chỗ ngập ngừng hoặc âm đuôi chưa rõ, 1–2 câu tiếng Việt),',
      '  "betterSentence": string (1 câu tiếng Anh mẫu ngắn gọn, tự nhiên để học sinh đọc lại)',
      '}'
    ].join('\n');

    const payload = {
      contents: [
        {
          parts: [
            { inlineData: { mimeType: cleanMime, data: cleanBase64 } },
            { text: prompt }
          ]
        }
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            score: { type: 'NUMBER' },
            transcript: { type: 'STRING' },
            contentFeedback: { type: 'STRING' },
            grammarFeedback: { type: 'STRING' },
            pronunciationFeedback: { type: 'STRING' },
            betterSentence: { type: 'STRING' }
          },
          required: [
            'score',
            'transcript',
            'contentFeedback',
            'grammarFeedback',
            'pronunciationFeedback',
            'betterSentence'
          ]
        },
        maxOutputTokens: 900,
        temperature: 0.3
      }
    };

    let geminiData = null;
    let lastErrStatus = 500;
    let lastErrText = '';

    for (let i = 0; i < GEMINI_MODELS.length; i++) {
      const model = GEMINI_MODELS[i];
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
      const modelPayload = model.includes('2.5')
        ? {
            ...payload,
            generationConfig: {
              ...payload.generationConfig,
              thinkingConfig: { thinkingBudget: 0 }
            }
          }
        : payload;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(modelPayload)
      });

      if (resp.ok) {
        geminiData = await resp.json();
        break;
      }

      lastErrStatus = resp.status;
      lastErrText = await resp.text();
      const isModelNotFound = resp.status === 404 || /not found|model/i.test(lastErrText);
      if (!isModelNotFound || i === GEMINI_MODELS.length - 1) {
        return res.status(lastErrStatus).json({ error: `Gemini API (${model}) lỗi: ${lastErrText}` });
      }
    }

    const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    const cleanedJson = jsonMatch ? jsonMatch[0] : '{}';
    let parsed = {};
    try {
      parsed = JSON.parse(cleanedJson);
    } catch (_) {
      parsed = {
        score: 0,
        transcript: '(Không phân tích được phản hồi)',
        contentFeedback: rawText,
        grammarFeedback: 'Ổn',
        pronunciationFeedback: 'Chưa đủ dữ liệu nhận xét phát âm.',
        betterSentence: ''
      };
    }

    const numScore = Number(parsed.score);
    const clampedScore = Number.isFinite(numScore) ? Math.min(10, Math.max(0, numScore)) : 0;
    const score = clampedScore.toFixed(1);
    const transcript = String(parsed.transcript || '(Không nghe rõ nội dung)').trim();
    const contentFeedback = String(parsed.contentFeedback || '').trim();
    const grammarFeedback = String(parsed.grammarFeedback || '').trim();
    const pronunciationFeedback = String(parsed.pronunciationFeedback || '').trim();
    const betterSentence = String(parsed.betterSentence || '').trim();

    const feedback = [
      contentFeedback ? `• Ý & Nội dung: ${contentFeedback}` : '',
      grammarFeedback ? `• Ngữ pháp: ${grammarFeedback}` : '',
      pronunciationFeedback ? `• Phát âm & Ngữ điệu: ${pronunciationFeedback}` : '',
      betterSentence ? `• Gợi ý nói hay hơn: ${betterSentence}` : ''
    ].filter(Boolean).join('\n');

    return res.status(200).json({
      score,
      transcript,
      contentFeedback,
      grammarFeedback,
      pronunciationFeedback,
      betterSentence,
      feedback
    });
  } catch (err) {
    console.error('grade-speaking gemini error:', err);
    return res.status(500).json({ error: err?.message || 'Lỗi xử lý chấm điểm Speaking.' });
  }
};
