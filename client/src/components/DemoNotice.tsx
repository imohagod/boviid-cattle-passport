import { AlertTriangle } from 'lucide-react';

interface DemoNoticeProps {
  text?: string;
}

export function DemoNotice({ text }: DemoNoticeProps) {
  return (
    <div className="demo-banner" role="status">
      <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
      <div>
        <strong>Демонстрационные данные.</strong>{' '}
        {text ??
          'На этом этапе показан макет интерфейса с примерными строками. Реальные сведения из книги Excel появятся после реализации импорта.'}
      </div>
    </div>
  );
}
