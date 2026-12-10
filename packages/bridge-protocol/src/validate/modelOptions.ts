/**
 * Validator for `model.select`'s `options`: the media and run settings Flow,
 * Flow Music and AI Studio pick beside the model.
 */
import {
  FLOWMUSIC_GHOSTWRITERS,
  FLOWMUSIC_PRODUCERS,
  IMAGE_BACKGROUNDS,
  MAX_SYSTEM_INSTRUCTION_LENGTH,
  type ModelSelectOptions,
} from '../ops';
import {
  optionalBoolean,
  optionalInt,
  optionalLiteral,
  optionalString,
  readObject,
  type Issue,
} from '../read';

const SETTING = { maxLength: 32 } as const;

export function readModelSelectOptions(
  raw: unknown,
  path: string,
  issues: Issue[],
): ModelSelectOptions {
  const rec = readObject(raw, path, issues);
  const mediaMode = optionalLiteral(rec, 'mediaMode', path, issues, [
    'image',
    'video',
    'audio',
  ] as const);
  const videoType = optionalLiteral(rec, 'videoType', path, issues, [
    'frames',
    'ingredients',
  ] as const);
  const aspectRatio = optionalString(rec, 'aspectRatio', path, issues, { maxLength: 16 });
  const duration = optionalString(rec, 'duration', path, issues, { maxLength: 16 });
  const count = optionalInt(rec, 'count', path, issues, { min: 1, max: 8 });
  const agentMode = optionalBoolean(rec, 'agentMode', path, issues);
  const resolution = optionalString(rec, 'resolution', path, issues, SETTING);
  const systemInstruction = optionalString(rec, 'systemInstruction', path, issues, {
    maxLength: MAX_SYSTEM_INSTRUCTION_LENGTH,
    allowEmpty: true,
  });
  const outputFormat = optionalString(rec, 'outputFormat', path, issues, SETTING);
  const background = optionalLiteral(rec, 'background', path, issues, IMAGE_BACKGROUNDS);
  const ghostwriter = optionalLiteral(rec, 'ghostwriter', path, issues, FLOWMUSIC_GHOSTWRITERS);
  const producer = optionalLiteral(rec, 'producer', path, issues, FLOWMUSIC_PRODUCERS);
  return {
    ...(mediaMode === undefined ? {} : { mediaMode }),
    ...(videoType === undefined ? {} : { videoType }),
    ...(aspectRatio === undefined ? {} : { aspectRatio }),
    ...(duration === undefined ? {} : { duration }),
    ...(count === undefined ? {} : { count }),
    ...(agentMode === undefined ? {} : { agentMode }),
    ...(resolution === undefined ? {} : { resolution }),
    ...(systemInstruction === undefined ? {} : { systemInstruction }),
    ...(outputFormat === undefined ? {} : { outputFormat }),
    ...(background === undefined ? {} : { background }),
    ...(ghostwriter === undefined ? {} : { ghostwriter }),
    ...(producer === undefined ? {} : { producer }),
  };
}
