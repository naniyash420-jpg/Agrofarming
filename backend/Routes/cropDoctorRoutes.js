const express = require("express");

const router = express.Router();
const MAX_IMAGE_DATA_LENGTH = 4_500_000;
const MAX_CONVERSATION_MESSAGES = 9;
const MAX_CONVERSATION_MESSAGE_LENGTH = 6000;
const MAX_FOLLOW_UP_LENGTH = 1500;
const IMAGE_DATA_URL_PATTERN = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=\r\n]+)$/;

router.post("/diagnose", async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return res.status(503).json({
            message: "AI Crop Doctor is not configured. Add GEMINI_API_KEY to backend/.env and restart the backend."
        });
    }

    const crop = String(req.body?.crop || "").trim();
    const symptoms = String(req.body?.symptoms || "").trim();
    const image = req.body?.image;
    const responseLanguages = {
        en: "English",
        hi: "Hindi",
        te: "Telugu",
        ta: "Tamil",
        kn: "Kannada",
        ml: "Malayalam"
    };
    const requestedLanguage = req.body?.language;
    const language = typeof requestedLanguage === "string" &&
        Object.prototype.hasOwnProperty.call(responseLanguages, requestedLanguage)
        ? requestedLanguage
        : "en";

    if (!symptoms || symptoms.length > 2500) {
        return res.status(400).json({
            message: "Describe the crop symptoms (up to 2,500 characters)."
        });
    }
    if (image !== undefined &&
        (typeof image !== "string" || image.length > MAX_IMAGE_DATA_LENGTH ||
            !IMAGE_DATA_URL_PATTERN.test(image))) {
        return res.status(400).json({
            message: "Upload a smaller JPEG, PNG, or WebP plant photo."
        });
    }

    const rawConversationHistory = req.body?.conversationHistory;
    if (rawConversationHistory !== undefined &&
        (!Array.isArray(rawConversationHistory) ||
            rawConversationHistory.length > MAX_CONVERSATION_MESSAGES)) {
        return res.status(400).json({
            message: "The voice conversation is too long. Start a new assessment."
        });
    }

    const conversationHistory = [];
    for (const message of rawConversationHistory || []) {
        if (!message || typeof message !== "object" ||
            !["user", "assistant"].includes(message.role) ||
            typeof message.text !== "string" ||
            !message.text.trim() ||
            message.text.trim().length > MAX_CONVERSATION_MESSAGE_LENGTH) {
            return res.status(400).json({
                message: "The voice conversation contains an invalid message."
            });
        }
        conversationHistory.push({
            role: message.role,
            text: message.text.trim()
        });
    }

    const rawQuestion = req.body?.question;
    if (rawQuestion !== undefined &&
        (typeof rawQuestion !== "string" ||
            !rawQuestion.trim() ||
            rawQuestion.trim().length > MAX_FOLLOW_UP_LENGTH)) {
        return res.status(400).json({
            message: "Keep follow-up questions under 1,500 characters."
        });
    }
    const question = typeof rawQuestion === "string" ? rawQuestion.trim() : "";

    const systemInstruction = [
        "You are an agricultural crop-health assistant. Give cautious, practical, non-definitive guidance.",
        "Assess only the plant symptoms described and visible in the supplied crop photo, if present.",
        "Use the earlier conversation to answer farmer follow-up questions in the context of the same crop and symptoms.",
        "State likely causes as possibilities, explain what evidence supports them, and ask useful follow-up questions if the evidence is insufficient.",
        "Prefer integrated pest management: inspect affected and healthy plants, improve cultural practices, isolate or remove affected material only when appropriate, and consult a local agricultural extension officer for serious or uncertain cases.",
        "Never prescribe pesticide brands, doses, mixtures, or application schedules. If chemical treatment may be needed, advise following the product label and local agricultural authority guidance.",
        "Mention that image-based diagnosis can be wrong and that a field inspection may be needed.",
        `Respond only in ${responseLanguages[language]} (language code ${language}), using its standard writing system. Keep every sentence in this language, even if the farmer's message or conversation history uses another language. Do not answer in Hindi unless Hindi was selected.`
    ].join("\n\n");

    const prompt = [
        `Crop: ${crop || "Not specified"}`,
        `Farmer's symptoms: ${symptoms}`
    ].join("\n\n");

    const parts = [{ text: prompt }];
    if (image) {
        const [, mimeType, data] = image.match(IMAGE_DATA_URL_PATTERN);
        parts.push({
            inline_data: {
                mime_type: `image/${mimeType}`,
                data: data.replace(/\s/g, "")
            }
        });
    }
    const contents = [{ role: "user", parts }];
    conversationHistory.forEach(message => {
        contents.push({
            role: message.role === "assistant" ? "model" : "user",
            parts: [{ text: message.text }]
        });
    });
    if (question) {
        contents.push({
            role: "user",
            parts: [{ text: `Farmer's follow-up question: ${question}` }]
        });
    }

    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    try {
        const response = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemInstruction }] },
                contents,
                generationConfig: {
                    temperature: 0.2,
                    maxOutputTokens: 900
                }
            }),
            signal: AbortSignal.timeout(45000)
        });

        if (response.status === 401 || response.status === 403) {
            console.error("CROP DOCTOR ERROR: Gemini rejected the configured API key.");
            return res.status(502).json({
                message: "Gemini rejected the API key. Check that GEMINI_API_KEY is active and has access to the Gemini API."
            });
        }
        if (response.status === 429) {
            return res.status(503).json({
                message: "The AI service is busy or its usage limit was reached. Please try again later."
            });
        }
        if (!response.ok) {
            console.error(`CROP DOCTOR ERROR: Gemini returned HTTP ${response.status}.`);
            return res.status(502).json({
                message: "The AI service could not complete the crop assessment. Please try again."
            });
        }

        const result = await response.json();
        const answer = (result.candidates?.[0]?.content?.parts || [])
            .map(part => part.text || "")
            .join("\n")
            .trim();

        if (!answer) {
            console.error("CROP DOCTOR ERROR: Gemini returned no diagnosis text.");
            return res.status(502).json({
                message: "The AI service returned no assessment. Please try again."
            });
        }

        res.json({ answer, model });
    } catch (error) {
        console.error("CROP DOCTOR ERROR:", error.name);
        res.status(error.name === "TimeoutError" ? 504 : 502).json({
            message: error.name === "TimeoutError"
                ? "The crop assessment timed out. Please try again."
                : "Unable to contact the AI service. Check the backend connection and try again."
        });
    }
});

module.exports = router;
