# widgets

React components that render a widget view on a player's device
(`WidgetView.tsx`). They receive the view the host sent and an `emit` callback
for the player's input, and hold no game logic. Widget schemas live in
`protocol/widgetSchemas.ts`.

Widgets that programmes define arrive already evaluated and are drawn by
`CustomWidgetView.tsx`, on phones, shared screens and the host's page alike.
