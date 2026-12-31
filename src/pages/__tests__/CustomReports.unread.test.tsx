import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/testUtils';
import { __setAppContextValue, __resetAppContextValue } from '../../test/mocks/AppContextSupabase';
import CustomReports from '../CustomReports';

/** "None yet" is said only once the list has been read, and was empty. */
describe('Custom reports: an empty list is not always "none yet"', () => {
  afterEach(() => { __resetAppContextValue(); });

  it('says so when they could not be read', () => {
    __setAppContextValue({ customReports: [], unreadAtBoot: ['customReports'] });
    renderWithProviders(<CustomReports />);
    expect(screen.getByText("Your reports couldn't be loaded")).toBeInTheDocument();
    expect(screen.queryByText(/No custom reports yet/)).not.toBeInTheDocument();
  });

  it('waits while they are still on their way', () => {
    __setAppContextValue({ customReports: [], isLoading: true });
    renderWithProviders(<CustomReports />);
    expect(screen.getByText('Loading your reports…')).toBeInTheDocument();
    expect(screen.queryByText(/No custom reports yet/)).not.toBeInTheDocument();
  });

  it('says there are none when there are none', () => {
    __setAppContextValue({ customReports: [], isLoading: false });
    renderWithProviders(<CustomReports />);
    expect(screen.getByText(/No custom reports yet/)).toBeInTheDocument();
  });
});
