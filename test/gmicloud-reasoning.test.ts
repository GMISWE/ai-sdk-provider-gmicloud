import type { LanguageModelV3Prompt } from '@ai-sdk/provider';
import { generateText, stepCountIs, tool } from 'ai';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { convertToGmicloudChatMessages } from '../src/convert-to-gmicloud-chat-messages.js';
import { createGmicloud } from '../src/index.js';

const prompt: LanguageModelV3Prompt = [
  {
    role: 'assistant',
    content: [
      { type: 'reasoning', text: 'Need the ' },
      { type: 'reasoning', text: 'weather.' },
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'getWeather', input: { city: 'Paris' } },
    ],
  },
];

describe('reasoning history', () => {
  it('sends reasoning back as reasoning_content on the assistant message', () => {
    expect(convertToGmicloudChatMessages(prompt, 'deepseek-ai/DeepSeek-V4-Pro')).toMatchObject([
      { role: 'assistant', reasoning_content: 'Need the weather.' },
    ]);
  });

  it.each(['deepseek-ai/DeepSeek-R1-0528', 'anthropic/claude-sonnet-4.6'])(
    'leaves reasoning out for %s',
    (modelId) => {
      const [message] = convertToGmicloudChatMessages(prompt, modelId);

      expect(message).not.toHaveProperty('reasoning_content');
    },
  );

  it('keeps reasoning_content in the second step of a tool call', async () => {
    const requests: Array<{ messages: unknown[] }> = [];
    const replies = [
      {
        content: null,
        reasoning_content: 'Need the weather.',
        tool_calls: [
          {
            id: 'call-1',
            type: 'function',
            function: { name: 'getWeather', arguments: '{"city":"Paris"}' },
          },
        ],
      },
      { content: 'It is 18C.' },
    ];
    const gmicloud = createGmicloud({
      apiKey: 'test-key',
      fetch: async (_url, init) => {
        requests.push(JSON.parse(String(init?.body)));

        return new Response(
          JSON.stringify({ choices: [{ message: replies[requests.length - 1] }] }),
          { headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    await generateText({
      model: gmicloud('deepseek-ai/DeepSeek-V4-Pro'),
      prompt: 'Weather in Paris?',
      tools: {
        getWeather: tool({
          inputSchema: z.object({ city: z.string() }),
          execute: async () => '18C',
        }),
      },
      stopWhen: stepCountIs(2),
    });

    expect(requests).toHaveLength(2);
    expect(requests[1]?.messages[1]).toMatchObject({
      role: 'assistant',
      reasoning_content: 'Need the weather.',
      tool_calls: [{ id: 'call-1' }],
    });
  });
});
