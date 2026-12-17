import React from 'react';
import { SectionMessage, Text } from '@forge/react';

/** Temporary screen used until each surface is built (D2–D4). */
export const Placeholder = ({ title, body }: { title: string; body: string }) => (
  <SectionMessage title={title} appearance="information">
    <Text>{body}</Text>
  </SectionMessage>
);
