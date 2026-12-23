Feature: Ready-made games and shared screens
  A host can start a ready-made game in a couple of taps. A TV can join as a
  shared screen: it shows the game to the room and isn't one of the players.

  Scenario: A category board is played on a TV, with phones as buzzers
    Given a host has started the ready-made game "Category board"
    And "Alice" and "Bob" have asked to join
    And a TV has asked to join
    When the host lets everyone in, with the TV
    Then the TV shows "Animals"
    And "Alice" can read how to play
    When the host taps "200"
    Then the TV shows "The galaxy we live in"
    When the host taps "Open buzzers"
    And "Bob" buzzes
    Then the TV shows "Bob"
    When the host taps "Right"
    Then the TV shows "The Milky Way"
    And every player sees that "Bob" has 200 points

  Scenario: Guesses are numbers, and the closest wins
    Given a host has started the ready-made game "Closest wins"
    And "Alice" and "Bob" have asked to join
    When the host lets everyone in
    And the host taps "Next question"
    And "Alice" guesses 300
    And "Bob" guesses 900
    And the host's controls say "2 of 2 guessed"
    And the host taps "Reveal"
    Then "Alice" is told "Closest!"
    And "Bob" is told "Over!"

  Scenario: A player's device is turned into a TV
    Given a host has created a game called "Spare laptop"
    And "Alice" and "Laptop" have asked to join
    When the host lets everyone in
    And the host makes "Laptop" a TV
    Then "Laptop" is showing the shared screen
    And the host has 1 player

  Scenario: A setup mistake mid-game is undone without touching the score
    Given a host has started the ready-made game "Category board"
    And "Alice" and "Bob" have asked to join
    When the host lets everyone in
    And the host taps "100"
    And the host taps "Open buzzers"
    And "Bob" buzzes
    And the host taps "Right"
    And the host taps "Back to the board"
    And the host removes all the "Clues"
    Then the host has no "200" to tap
    And captured as "live"
    When the host undoes the setup change "delete 16 rows in Clues"
    Then the host has a "200" to tap
    And every player sees that "Bob" has 100 points
