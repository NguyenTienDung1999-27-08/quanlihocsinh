const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-2.5-flash'];

async function callGemini(key, payload) {
  let lastErr = null;
  for (let i = 0; i < GEMINI_MODELS.length; i++) {
    const model = GEMINI_MODELS[i];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (resp.ok) {
      return resp.json();
    }
    const errText = await resp.text();
    const err = new Error(`Gemini API (${model}) lỗi ${resp.status}: ${errText}`);
    err.status = resp.status;
    lastErr = err;
    const isFallbackErr = resp.status === 404 || resp.status === 400 || /NOT_FOUND|INVALID_ARGUMENT|not found/i.test(errText);
    if (!isFallbackErr || i === GEMINI_MODELS.length - 1) {
      throw err;
    }
  }
  throw lastErr;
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

  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return res.status(500).json({ error: 'Thiếu GEMINI_API_KEY trên Vercel' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    if (body.action === 'grade_writing') {
      const { question, studentAnswer, passageContext } = body;
      const ansText = String(studentAnswer || '').trim();
      if (!ansText) {
        const emptyFb = [
          '• Điểm: 0.0/10',
          '• Ý & Cấu trúc câu: Học viên bỏ trống câu trả lời.',
          '• Ngữ pháp & Chính tả: Chưa có dữ liệu để chấm.',
          '• Gợi ý viết hay hơn: Hãy viết câu trả lời hoàn chỉnh bằng tiếng Anh.'
        ].join('\n');
        return res.status(200).json({
          score: '0.0',
          contentFeedback: 'Học viên bỏ trống câu trả lời.',
          grammarFeedback: 'Chưa có dữ liệu để chấm.',
          betterSentence: '',
          feedback: emptyFb
        });
      }
      const writingPrompt = [
        'Bạn là giáo viên tiếng Anh chấm câu Tự luận / Trả lời câu hỏi cho học sinh Việt Nam.',
        passageContext ? `Ngữ cảnh / Đoạn văn: ${passageContext}` : '',
        `Đề bài / Câu hỏi: ${question || '(Không có)'}`,
        `Bài viết của học sinh: "${ansText}"`,
        '',
        'Hãy chấm ngắn gọn, rõ ràng (thang 0 đến 10):',
        '- Nếu lạc đề, vô nghĩa hoặc chép lại nguyên văn đề bài: tối đa 2.0/10.',
        '- Chỉ rõ lỗi sai ngữ pháp và chính tả nếu có.',
        'Trả về JSON thuần đúng 4 trường: score, contentFeedback (Ý & Cấu trúc câu), grammarFeedback (Ngữ pháp & Chính tả), betterSentence (Gợi ý viết hay hơn).'
      ].filter(Boolean).join('\n');

      const wData = await callGemini(key, {
        contents: [{ parts: [{ text: writingPrompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              score: { type: 'NUMBER' },
              contentFeedback: { type: 'STRING' },
              grammarFeedback: { type: 'STRING' },
              betterSentence: { type: 'STRING' }
            },
            required: ['score', 'contentFeedback', 'grammarFeedback', 'betterSentence']
          },
          maxOutputTokens: 500,
          temperature: 0.2
        }
      });

      const wRaw = String(wData?.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
      const wMatch = wRaw.match(/\{[\s\S]*\}/);
      let wParsed = {};
      try {
        wParsed = JSON.parse(wMatch ? wMatch[0] : '{}');
      } catch (_) {
        wParsed = {
          score: 5,
          contentFeedback: 'Đã trả lời đúng trọng tâm.',
          grammarFeedback: 'Không phân tích được chi tiết.',
          betterSentence: ''
        };
      }
      const wNum = Number(wParsed.score);
      const wScore = (Number.isFinite(wNum) ? Math.min(10, Math.max(0, wNum)) : 0).toFixed(1);
      const contentFeedback = String(wParsed.contentFeedback || '').trim();
      const grammarFeedback = String(wParsed.grammarFeedback || '').trim();
      const betterSentence = String(wParsed.betterSentence || '').trim();
      const feedback = [
        `• Điểm: ${wScore}/10`,
        contentFeedback ? `• Ý & Cấu trúc câu: ${contentFeedback}` : '',
        grammarFeedback ? `• Ngữ pháp & Chính tả: ${grammarFeedback}` : '',
        betterSentence ? `• Gợi ý viết hay hơn: ${betterSentence}` : ''
      ].filter(Boolean).join('\n');

      return res.status(200).json({
        score: wScore,
        contentFeedback,
        grammarFeedback,
        betterSentence,
        feedback
      });
    }

    const { audioBase64, mimeType, question, transcriptContext } = body;
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'Thiếu dữ liệu audioBase64.' });
    }

    const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
    if (!cleanBase64) {
      return res.status(400).json({ error: 'File ghi âm rỗng.' });
    }
    const cleanMime = (mimeType || 'audio/webm').split(';')[0].trim();

    // BƯỚC 1 (Nghe mù - Blind Transcription): CHỈ gửi audio, TUYỆT ĐỐI KHÔNG gửi câu hỏi hay bài mẫu
    const blindPrompt = [
      'Listen to this audio carefully and transcribe verbatim ONLY the exact English words clearly spoken by the speaker.',
      'Do NOT guess, invent, extrapolate, or autocomplete any words.',
      'If the audio is silent, only background noise, unintelligible, gibberish, not English, or contains fewer than 2 clear English words, output EXACTLY: [UNCLEAR]'
    ].join(' ');

    const step1Data = await callGemini(key, {
      contents: [
        {
          parts: [
            { inlineData: { mimeType: cleanMime, data: cleanBase64 } },
            { text: blindPrompt }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.0,
        maxOutputTokens: 200
      }
    });

    const rawTranscript = String(step1Data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
    const enWords = rawTranscript.replace(/[^a-zA-Z0-9'\s]/g, ' ').trim().split(/\s+/).filter(Boolean);

    if (!rawTranscript || /\[UNCLEAR\]/i.test(rawTranscript) || enWords.length < 2) {
      const unclearFb = [
        '• Ý & Nội dung: Không nghe rõ câu trả lời hoặc câu nói quá ngắn/chưa đúng câu.',
        '• Ngữ pháp: Chưa đánh giá được do chưa có câu trả lời rõ ràng.',
        '• Phát âm & Ngữ điệu: Cần nói to, rõ ràng hơn và trả lời thành câu tiếng Anh hoàn chỉnh.',
        '• Gợi ý nói hay hơn: (Hãy thu âm lại câu trả lời rõ ràng hơn)'
      ].join('\n');
      return res.status(200).json({
        score: '0.0',
        transcript: 'Không nghe rõ / Nói chưa đúng câu',
        contentFeedback: 'Không nghe rõ câu trả lời hoặc câu nói quá ngắn/chưa đúng câu.',
        grammarFeedback: 'Chưa đánh giá được do chưa có câu trả lời rõ ràng.',
        pronunciationFeedback: 'Cần nói to, rõ ràng hơn và trả lời thành câu tiếng Anh hoàn chỉnh.',
        betterSentence: '',
        feedback: unclearFb
      });
    }

    // BƯỚC 2 (Chấm điểm khắt khe): gửi chữ Bước 1 + câu hỏi + Full Sub Audio
    const gradePrompt = [
      'Bạn là giáo viên tiếng Anh chấm bài nói khắt khe cho học sinh Việt Nam.',
      `Full Sub Audio: ${transcriptContext || '(Không có)'}`,
      `Câu hỏi: ${question || '(Không có)'}`,
      `Bản gỡ băng học sinh nói: "${rawTranscript}"`,
      '',
      'Quy tắc chấm điểm khắt khe (thang 0 đến 10):',
      '- Nếu học sinh nói sai ý, lạc đề, vô nghĩa hoặc lặp lại nguyên văn câu hỏi thì chấm TỐI ĐA 2.0/10.',
      '- Nếu trả lời đúng ý chính nhưng sai nhẹ ngữ pháp/từ vựng thì cho 7.0–8.5 và chỉ ra lỗi cụ thể.',
      '- Trả lời đúng, tự nhiên, ngữ pháp chuẩn cho 8.5–10.0.',
      '',
      'Trả về JSON thuần đúng 5 trường: score, contentFeedback, grammarFeedback, pronunciationFeedback, betterSentence.'
    ].join('\n');

    const step2Data = await callGemini(key, {
      contents: [{ parts: [{ text: gradePrompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            score: { type: 'NUMBER' },
            contentFeedback: { type: 'STRING' },
            grammarFeedback: { type: 'STRING' },
            pronunciationFeedback: { type: 'STRING' },
            betterSentence: { type: 'STRING' }
          },
          required: ['score', 'contentFeedback', 'grammarFeedback', 'pronunciationFeedback', 'betterSentence']
        },
        maxOutputTokens: 600,
        temperature: 0.2
      }
    });

    const rawText = String(step2Data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    const cleanedJson = jsonMatch ? jsonMatch[0] : '{}';
    let parsed = {};
    try {
      parsed = JSON.parse(cleanedJson);
    } catch (_) {
      parsed = {
        score: 0,
        contentFeedback: 'Không phân tích được phản hồi chấm điểm.',
        grammarFeedback: 'Ổn',
        pronunciationFeedback: 'Cần nói rõ ràng và đúng trọng âm hơn.',
        betterSentence: ''
      };
    }

    const numScore = Number(parsed.score);
    const clampedScore = Number.isFinite(numScore) ? Math.min(10, Math.max(0, numScore)) : 0;
    const score = clampedScore.toFixed(1);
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
      transcript: rawTranscript,
      contentFeedback,
      grammarFeedback,
      pronunciationFeedback,
      betterSentence,
      feedback
    });
  } catch (err) {
    console.error('grade-speaking error:', err);
    return res.status(err?.status || 500).json({ error: err?.message || 'Lỗi xử lý chấm điểm Speaking.' });
  }
};
