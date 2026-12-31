import React from 'react';
import { useTheme } from '../../hooks/useTheme';

export const TechBackground: React.FC = () => {
  const { appearance } = useTheme();
  const flat = appearance === 'pure' || appearance === 'midnight' || appearance === 'paper' || appearance === 'comic';

  return <div className={'app-backdrop absolute inset-0 -z-10 overflow-hidden pointer-events-none' + (flat ? ' flat' : '')} />;
};
