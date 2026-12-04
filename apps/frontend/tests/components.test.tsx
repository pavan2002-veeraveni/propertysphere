import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { Button, StatCard, StatusBadge, EmptyState } from '../components/ui';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/',
}));

describe('PropertySphere UI Components', () => {
  it('renders StatusBadge with formatted label', () => {
    render(<StatusBadge status="PENDING_SIGNATURE" />);
    expect(screen.getByText('PENDING SIGNATURE')).toBeInTheDocument();
  });

  it('renders StatCard metric and subtext', () => {
    render(<StatCard label="Portfolio Occupancy" value="88%" subtext="11 of 12 units" />);
    expect(screen.getByText('Portfolio Occupancy')).toBeInTheDocument();
    expect(screen.getByText('88%')).toBeInTheDocument();
    expect(screen.getByText('11 of 12 units')).toBeInTheDocument();
  });

  it('renders EmptyState with call-to-action', () => {
    render(
      <EmptyState
        title="No listings found"
        description="Try resetting filters"
        action={<Button>Reset</Button>}
      />,
    );
    expect(screen.getByText('No listings found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();
  });
});
