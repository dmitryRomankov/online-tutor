import { Eye, EyeOff } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import type { useAuthForm } from './useAuthForm';

const phoneInputClass = 'phone:min-h-11';

export function AuthFields({
  registering,
  field,
  errors,
  visible,
  togglePassword,
}: Pick<
  ReturnType<typeof useAuthForm>,
  'registering' | 'field' | 'errors' | 'visible' | 'togglePassword'
>) {
  return (
    <>
      {registering &&
        (['name', 'lastname'] as const).map((nameField) => (
          <Field
            className="order-1 min-w-0 gap-2"
            data-invalid={Boolean(errors[nameField])}
            key={nameField}
          >
            <FieldLabel htmlFor={nameField}>
              {nameField === 'name' ? 'Name' : 'Last name'}
            </FieldLabel>
            <Input
              id={nameField}
              className={phoneInputClass}
              {...field(nameField)}
              autoComplete={nameField === 'name' ? 'given-name' : 'family-name'}
              placeholder={nameField === 'name' ? 'Enter your name' : 'Enter your last name'}
              maxLength={200}
              required
              aria-invalid={Boolean(errors[nameField])}
              aria-describedby={errors[nameField] ? `${nameField}-error` : undefined}
            />
            {errors[nameField] && (
              <FieldError id={`${nameField}-error`} errors={[errors[nameField]]} />
            )}
          </Field>
        ))}
      <Field className="order-1 min-w-0 gap-2" data-invalid={Boolean(errors.email)}>
        <FieldLabel htmlFor="email">Email</FieldLabel>
        <Input
          id="email"
          className={phoneInputClass}
          {...field('email')}
          autoComplete="email"
          type="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="Enter your email"
          maxLength={254}
          required
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? 'email-error' : undefined}
        />
        {errors.email && <FieldError id="email-error" errors={[errors.email]} />}
      </Field>
      <Field className="order-2 min-w-0 gap-2" data-invalid={Boolean(errors.password)}>
        <FieldLabel htmlFor="password">Password</FieldLabel>
        <div className="relative">
          <Input
            id="password"
            className={`${phoneInputClass} pr-12`}
            {...field('password')}
            type={visible ? 'text' : 'password'}
            autoComplete={registering ? 'new-password' : 'current-password'}
            placeholder="Enter your password"
            required
            aria-invalid={Boolean(errors.password)}
            aria-describedby={
              errors.password ? 'password-error' : registering ? 'password-help' : undefined
            }
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute inset-y-0 right-0 h-auto w-11"
            aria-label={visible ? 'Hide password' : 'Show password'}
            aria-pressed={visible}
            onClick={togglePassword}
          >
            {visible ? <EyeOff /> : <Eye />}
          </Button>
        </div>
        {errors.password && <FieldError id="password-error" errors={[errors.password]} />}
        {registering && (
          <FieldDescription id="password-help" className="field-hint">
            At least 5 characters.
          </FieldDescription>
        )}
      </Field>
      {registering && (
        <Field className="order-3 min-w-0 gap-2" data-invalid={Boolean(errors.confirmation)}>
          <FieldLabel htmlFor="confirmation">Confirm password</FieldLabel>
          <Input
            id="confirmation"
            className={phoneInputClass}
            {...field('confirmation')}
            type={visible ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="Enter your password again"
            required
            aria-invalid={Boolean(errors.confirmation)}
            aria-describedby={errors.confirmation ? 'confirmation-error' : undefined}
          />
          {errors.confirmation && (
            <FieldError id="confirmation-error" errors={[errors.confirmation]} />
          )}
        </Field>
      )}
    </>
  );
}
