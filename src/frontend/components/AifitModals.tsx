import React, { useState } from 'react';
import {
  Button,
  ErrorMessage,
  HelperMessage,
  Label,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  Stack,
  Text,
  TextArea,
  Textfield,
} from '@forge/react';
import { CRITERIA_TEMPLATE } from '../../aifit/actions';

type Submit = (input: Record<string, string>) => Promise<string | null>;

/** AF-FR-20: edit the template, then append it to the description. */
export const AddCriteriaModal = ({ onClose, onSubmit }: { onClose: () => void; onSubmit: Submit }) => {
  const [text, setText] = useState(CRITERIA_TEMPLATE);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    setError(await onSubmit({ text }));
    setSaving(false);
  };

  return (
    <Modal onClose={onClose} width="medium" label="Add acceptance criteria">
      <ModalHeader>
        <ModalTitle>Add acceptance criteria</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.100">
          <Text>
            Replace the text in &lt; &gt; with testable criteria. Lines starting with "- " become list items; other lines become
            headings.
          </Text>
          <Label labelFor="aifit-criteria">Criteria</Label>
          <TextArea
            id="aifit-criteria"
            value={text}
            minimumRows={8}
            isMonospaced
            isInvalid={Boolean(error)}
            onChange={(e) => setText(String(e.target.value ?? ""))}
          />
          {error ? <ErrorMessage>{error}</ErrorMessage> : <HelperMessage>This is added to the end of the description. Nothing is replaced.</HelperMessage>}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>
          Cancel
        </Button>
        <Button appearance="primary" onClick={() => void submit()} isDisabled={saving}>
          Append to description
        </Button>
      </ModalFooter>
    </Modal>
  );
};

/** AF-FR-22: add a design link (remote link) to the work item. */
export const LinkDesignModal = ({ onClose, onSubmit, domain }: { onClose: () => void; onSubmit: Submit; domain: string }) => {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    setError(await onSubmit({ url, title }));
    setSaving(false);
  };

  return (
    <Modal onClose={onClose} width="small" label="Link a design">
      <ModalHeader>
        <ModalTitle>Link a design</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.100">
          <Label labelFor="aifit-design-url">Design link</Label>
          <Textfield
            id="aifit-design-url"
            value={url}
            placeholder={`https://www.${domain}/design/…`}
            isInvalid={Boolean(error)}
            onChange={(e) => setUrl(String(e.target.value ?? ""))}
          />
          {error ? <ErrorMessage>{error}</ErrorMessage> : <HelperMessage>{`Use a ${domain} link.`}</HelperMessage>}
          <Label labelFor="aifit-design-title">Title (optional)</Label>
          <Textfield
            id="aifit-design-title"
            value={title}
            placeholder="Registration form"
            onChange={(e) => setTitle(String(e.target.value ?? ""))}
          />
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>
          Cancel
        </Button>
        <Button appearance="primary" onClick={() => void submit()} isDisabled={saving || url.trim().length === 0}>
          Link design
        </Button>
      </ModalFooter>
    </Modal>
  );
};
