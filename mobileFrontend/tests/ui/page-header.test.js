import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { PageHeader, PageHeaderAction } from '../../src/components/ui/PageHeader';
import theme from '../../src/styles/theme';

test('shared page header has a full-width band with the existing theme and action semantics', async () => {
  const create = jest.fn();
  await render(<PageHeader title="Invoice management" subtitle="3 total invoices"><PageHeaderAction icon="add" label="Create invoice" onPress={create} /></PageHeader>);
  expect(screen.getByTestId('page-header')).toHaveStyle({ width: '100%', backgroundColor: theme.colors.primary, flexShrink: 0 });
  expect(screen.getByRole('header', { name: 'Invoice management' })).toBeOnTheScreen();
  expect(screen.getByText('3 total invoices')).toBeOnTheScreen();
  await userEvent.press(screen.getByRole('button', { name: 'Create invoice' }));
  expect(create).toHaveBeenCalledTimes(1);
});

test('busy export action keeps its accessible name and prevents duplicate execution', async () => {
  const exportSummary = jest.fn();
  await render(<PageHeader title="Inventory" subtitle="51 products tracked"><PageHeaderAction icon="picture-as-pdf" label="Preparing…" accessibilityLabel="Inventory Summary" disabled busy onPress={exportSummary} /></PageHeader>);
  const button = screen.getByRole('button', { name: 'Inventory Summary' });
  expect(button).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Inventory Summary', disabled: true, busy: true })).toBeOnTheScreen();
  await userEvent.press(button);
  expect(exportSummary).not.toHaveBeenCalled();
});


test('shared header back and close controls remain independently accessible', async () => {
  const back = jest.fn(), close = jest.fn();
  await render(<PageHeader title="Select address" subtitle="Saved profiles" onBack={back} backLabel="Back to invoice" onClose={close} closeLabel="Close create invoice" />);
  await userEvent.press(screen.getByRole('button', { name: 'Back to invoice' }));
  expect(back).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();
  await userEvent.press(screen.getByRole('button', { name: 'Close create invoice' }));
  expect(close).toHaveBeenCalledTimes(1);
});
