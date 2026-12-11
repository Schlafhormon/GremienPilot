import type { StepIndicatorProps } from '../types';

const steps = ['Start', 'Prüfen', 'Exportieren'];

export default function StepIndicator({ currentStep }: StepIndicatorProps) {
  return (
    <ol id="session-steps" aria-label="Sitzungsablauf" className="mb-5 flex items-center justify-center gap-2 text-sm sm:gap-4">
      {steps.map((label, index) => {
        const active = index + 1 === currentStep;
        return (
          <li key={label} aria-current={active ? 'step' : undefined}
            className={`flex items-center gap-1.5 sm:gap-2 ${active ? 'font-semibold text-blue-800' : 'text-gray-600'}`}>
            {index > 0 && <span aria-hidden="true" className="mr-1 h-px w-3 bg-gray-300 sm:w-8" />}
            <span aria-hidden="true" className={`grid h-6 w-6 place-items-center rounded-full text-xs ${active ? 'bg-blue-700 text-white' : 'bg-gray-200 text-gray-700'}`}>
              {index + 1}
            </span>
            {label}
          </li>
        );
      })}
    </ol>
  );
}
