import { useTheme } from '../theme';

interface ThemeToggleProps {
  compact?: boolean;
}

export default function ThemeToggle({ compact = false }: ThemeToggleProps) {
  const { theme, setTheme } = useTheme();
  const light = theme === 'light';

  return (
    <div
      className={`theme-toggle${compact ? ' compact' : ''}`}
      role="group"
      aria-label="界面配色"
    >
      <button
        type="button"
        className={light ? 'active' : undefined}
        onClick={() => setTheme('light')}
        aria-pressed={light}
        title="切换到亮色模式"
      >
        <span className="theme-icon" aria-hidden="true">
          ☀
        </span>
        <span className="theme-label">亮色</span>
      </button>
      <button
        type="button"
        className={!light ? 'active' : undefined}
        onClick={() => setTheme('dark')}
        aria-pressed={!light}
        title="切换到暗色模式"
      >
        <span className="theme-icon" aria-hidden="true">
          ☾
        </span>
        <span className="theme-label">暗色</span>
      </button>
    </div>
  );
}