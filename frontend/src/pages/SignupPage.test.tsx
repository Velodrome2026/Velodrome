import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { fakeApi } from '../test/fakeApi'
import { openApp } from '../test/openApp'

const button = (name: string) => screen.getByRole('button', { name })
const password = () => screen.getByLabelText(/^Password/)

async function openSignup(api?: ReturnType<typeof fakeApi>) {
  const opened = await openApp({ as: null, api })
  await userEvent.click(button('Create an account'))
  return opened
}

async function fillIn(repeated = 'long enough') {
  await userEvent.type(screen.getByLabelText('Name'), 'Noa Bar')
  await userEvent.type(screen.getByLabelText('Email'), 'noa@velodrome.test')
  await userEvent.type(password(), 'long enough')
  await userEvent.type(screen.getByLabelText('Repeat password'), repeated)
}

test('the form opens from the login page, and there is a way back', async () => {
  const api = await openSignup()
  expect(screen.getByRole('heading', { name: 'Create an account' })).toBeInTheDocument()
  expect(document.title).toBe('Create an account - Velodrome')
  expect(screen.getByLabelText('Name')).toHaveFocus()
  await userEvent.click(button('Back to sign in'))
  expect(screen.getByRole('heading', { name: 'Sign in to Velodrome' })).toBeInTheDocument()
  expect(api.fetch).not.toHaveBeenCalled()
})

test('an old sign-in error is gone after coming back', async () => {
  await openApp({ as: null })
  await userEvent.type(screen.getByLabelText('Email'), 'noa@velodrome.test')
  await userEvent.type(screen.getByLabelText('Password'), 'wrong')
  await userEvent.click(button('Sign in'))
  await screen.findByRole('alert')
  await userEvent.click(button('Create an account'))
  await userEvent.click(button('Back to sign in'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('passwords that differ send nothing and keep what was typed', async () => {
  const api = await openSignup()
  await fillIn('something else')
  await userEvent.click(button('Send request'))
  expect(screen.getByRole('alert')).toHaveTextContent("The passwords don't match.")
  expect(screen.getByLabelText('Name')).toHaveValue('Noa Bar')
  expect(api.fetch).not.toHaveBeenCalled()
})

test('success appears only after the server has answered', async () => {
  const api = fakeApi()
  let answer: (response: Response) => void = () => {}
  api.fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
  await openSignup(api)
  await fillIn()
  await userEvent.click(button('Send request'))
  expect(button('Send request')).toHaveAttribute('aria-disabled', 'true')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()

  await act(async () => answer(new Response('null', { status: 202 })))
  expect(screen.getByRole('status')).toHaveTextContent('An admin must approve a new account before you can sign in.')
  expect(screen.queryByLabelText('Name')).not.toBeInTheDocument()
  expect(button('Back to sign in')).toHaveFocus()

  const [path, init] = api.fetch.mock.calls[0]
  expect(path).toBe('/api/auth/signup')
  expect(JSON.parse(String(init?.body))).toEqual({
    name: 'Noa Bar',
    email: 'noa@velodrome.test',
    password: 'long enough',
  })
})

test.each(['the button', 'a field'])('a second send is ignored, and after a failure the focus is still on %s', async (from) => {
  const api = fakeApi()
  let answer: (response: Response) => void = () => {}
  api.fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
  await openSignup(api)
  await fillIn()
  const sender = from === 'the button' ? button('Send request') : screen.getByLabelText('Repeat password')
  sender.focus()
  await userEvent.keyboard('{Enter}{Enter}')
  await userEvent.click(button('Send request'))
  sender.focus()
  expect(api.fetch).toHaveBeenCalledTimes(1)

  await act(async () => answer(new Response(JSON.stringify({ detail: 'Database unavailable' }), { status: 503 })))
  expect(screen.getByRole('alert')).toHaveTextContent('Database unavailable')
  expect(sender).toHaveFocus()
  expect(button('Send request')).toHaveAttribute('aria-disabled', 'false')
})

test('an error disappears when the form is edited', async () => {
  await openSignup()
  await fillIn('something else')
  await userEvent.click(button('Send request'))
  expect(screen.getByRole('alert')).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Repeat password'), 'x')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('a failure shows its message, keeps what was typed, and can be tried again', async () => {
  const api = await openSignup()
  api.fail('/api/auth/signup', 'Database unavailable')
  await fillIn()
  await userEvent.click(button('Send request'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Database unavailable')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Email')).toHaveValue('noa@velodrome.test')
  expect(password()).toHaveValue('long enough')
  await userEvent.click(button('Send request'))
  expect(await screen.findByRole('status')).toHaveTextContent('Your request was received.')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})
