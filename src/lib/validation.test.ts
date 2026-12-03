import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SimulationStep1Schema,
  SimulationStep2Schema,
  SimulationFormSchema,
  SimulationCreateSchema,
} from './validation';

describe('Simulation Zod validation', () => {
  it('requires scenarioPrompt (min 10) and simulationType on Step 1, while More Details is optional', () => {
    const valid = SimulationStep1Schema.safeParse({
      scenarioPrompt: 'An AI sleep companion device for busy professionals.',
      additionalDetails: '',
      simulationType: 'product',
    });
    assert.equal(valid.success, true);

    const shortPrompt = SimulationStep1Schema.safeParse({
      scenarioPrompt: 'Too short',
      simulationType: 'product',
    });
    assert.equal(shortPrompt.success, false);
  });

  it('requires domain (min 2) and audienceDescription (min 10) on Step 2', () => {
    const missingDomain = SimulationStep2Schema.safeParse({
      domain: ' ',
      audienceDescription: 'Working professionals aged 25-45 in urban cities.',
    });
    assert.equal(missingDomain.success, false);

    const missingAudience = SimulationStep2Schema.safeParse({
      domain: 'Consumer Hardware',
      audienceDescription: 'short',
    });
    assert.equal(missingAudience.success, false);

    const valid = SimulationStep2Schema.safeParse({
      domain: 'Consumer Hardware',
      audienceDescription: 'Working professionals aged 25-45 in urban cities.',
    });
    assert.equal(valid.success, true);
  });

  it('validates full simulation form and API create schema', () => {
    const form = SimulationFormSchema.safeParse({
      scenarioPrompt: 'An AI sleep companion device for busy professionals.',
      simulationType: 'product',
      domain: 'Consumer Hardware',
      audienceDescription: 'Working professionals aged 25-45 in urban cities.',
      agentCount: 15,
      totalRounds: 2,
    });
    assert.equal(form.success, true);

    const badApi = SimulationCreateSchema.safeParse({
      title: 'ab',
      scenarioPrompt: 'Valid scenario prompt over 10 chars',
      domain: 'A',
      agentCount: 15,
      totalRounds: 2,
    });
    assert.equal(badApi.success, false);
  });
});
