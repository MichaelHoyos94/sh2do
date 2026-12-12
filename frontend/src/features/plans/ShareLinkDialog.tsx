import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

/** Confirmación de revocar o regenerar el enlace: el actual deja de funcionar. El resultado lo muestra la sección. */
export function ShareLinkDialog({
  trigger,
  title,
  description,
  confirm,
  onConfirm,
  pending,
  failed,
}: {
  trigger: string;
  title: string;
  description: string;
  confirm: string;
  onConfirm: () => void;
  pending: boolean;
  /** La última petición confirmada falló. */
  failed: boolean;
}) {
  const confirmed = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Tras un error nadie toma el foco: vuelve al disparador. En el éxito lo toma el resultado (el campo con la URL
  // nueva o el aviso de revocación).
  useEffect(() => {
    if (failed && document.activeElement === document.body) triggerRef.current?.focus();
  }, [failed]);

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        {/* aria-disabled y no disabled: conserva el foco; el clic se ignora mientras hay una petición. */}
        <Button
          ref={triggerRef}
          type="button"
          variant="outline"
          aria-disabled={pending}
          onClick={(e) => pending && e.preventDefault()}
        >
          {trigger}
        </Button>
      </AlertDialogTrigger>
      {/* Tras confirmar no se devuelve el foco al disparador: Radix lo haría con un retraso y se lo quitaría
          al resultado si la respuesta llega antes (QA m2). */}
      <AlertDialogContent
        onCloseAutoFocus={(e) => {
          if (confirmed.current) e.preventDefault();
          confirmed.current = false;
        }}
      >
        <AlertDialogTitle className="text-lg font-bold">{title}</AlertDialogTitle>
        <AlertDialogDescription className="text-muted-foreground">
          {description}
        </AlertDialogDescription>
        <div className="flex flex-wrap justify-end gap-3">
          <AlertDialogCancel asChild>
            <Button variant="outline">Volver</Button>
          </AlertDialogCancel>
          <AlertDialogAction asChild>
            <Button
              variant="destructive"
              onClick={() => {
                confirmed.current = true;
                onConfirm();
              }}
            >
              {confirm}
            </Button>
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
