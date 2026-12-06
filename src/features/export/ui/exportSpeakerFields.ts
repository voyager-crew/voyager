import type { ExportSpeakerLabels, ExportSpeakerLabelOverrides } from '../types/export';
import type { ExportDialogOptions } from './exportDialogOptions';

export function createSpeakerNamesSection(
  options: ExportDialogOptions,
  speakerLabelOverrides: ExportSpeakerLabelOverrides | null,
): HTMLElement | null {
  const speakerNames = options.speakerNames;
  if (!speakerNames || options.speakerLabelsEnabled === false || !speakerLabelOverrides) {
    return null;
  }

  const section = document.createElement('div');
  section.className = 'gv-export-speakers-section';

  const title = document.createElement('div');
  title.className = 'gv-export-speakers-title';
  title.textContent = speakerNames.title;

  const fields = document.createElement('div');
  fields.className = 'gv-export-speakers-fields';

  const createField = (
    id: string,
    labelText: string,
    key: keyof ExportSpeakerLabels,
  ): HTMLElement => {
    const field = document.createElement('div');
    field.className = 'gv-export-speaker-field';

    const label = document.createElement('label');
    label.className = 'gv-export-speaker-label';
    label.htmlFor = id;
    label.textContent = labelText;

    const input = document.createElement('input');
    input.id = id;
    input.type = 'text';
    input.className = 'gv-export-speaker-input';
    input.autocomplete = 'off';
    const defaultValue = key === 'user' ? speakerNames.userDefault : speakerNames.assistantDefault;
    input.value = speakerLabelOverrides[key] ?? defaultValue;
    input.addEventListener('input', () => {
      const normalized = input.value.trim();
      if (!normalized) {
        delete speakerLabelOverrides[key];
      } else {
        speakerLabelOverrides[key] = normalized;
      }
      options.onSpeakerLabelOverridesChange?.({ ...speakerLabelOverrides });
    });

    field.appendChild(label);
    field.appendChild(input);
    return field;
  };

  fields.appendChild(createField('gv-export-speaker-user', speakerNames.userLabel, 'user'));
  fields.appendChild(
    createField('gv-export-speaker-assistant', speakerNames.assistantLabel, 'assistant'),
  );

  section.appendChild(title);
  section.appendChild(fields);
  return section;
}
