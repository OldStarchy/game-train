Feature: Drawing, and looking back at the end
  Players draw on their phones. Drawings are kept with the game, so they can be
  voted on, shown on a TV and looked back at in the recap.

  Scenario: Drawings are voted on, then everyone sees the recap after the game
    Given a host has started the ready-made game "Draw and vote"
    And "Alice" and "Bob" have asked to join
    And a TV has asked to join
    When the host lets everyone in, with the TV
    And the host taps "Next drawing"
    And "Alice" draws a line and sends it
    And "Bob" draws a line and sends it
    Then the TV shows "2 of 2 have sent a drawing"
    When the host taps "Start voting"
    Then the TV shows 2 drawings
    When "Alice" taps "This one"
    And the host taps "Show the results"
    Then the TV shows "1 vote"
    But "Bob" can't see the recap
    When the host ends the game
    And the host shows everyone the recap
    Then "Bob" sees "Bob: 1 vote" in the recap, with a drawing
    And the TV recap says "Bob: 1 vote"

  Scenario: A secret stays secret until the recap
    Given a host has created a game called "Imposters"
    And "Alice" and "Bob" have asked to join
    When the host lets everyone in
    And the host tells only "Alice" "You are the imposter"
    And the host clears the screens
    And the host shows everyone the recap
    Then "Bob" sees "Told Alice: You are the imposter" in the recap
    When the host puts the recap away
    Then "Bob" can't see the recap
