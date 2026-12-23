Feature: Programmes
  A host prepares a game in advance, with no players around: its rules,
  teams and tags. They rehearse it with pretend players, then start a real
  game from it, set up and ready.

  Scenario: A host prepares and rehearses a game alone, then runs it with players
    Given a host has a new programme called "Quiz night"
    When the host adds the example rule "Point for the buzz winner"
    And the host saves the programme
    And the host starts rehearsing
    And the host shows a buzzer
    And pretend player "Ben" buzzes
    Then the host sees that "Ben" buzzed first
    And the inspector shows "Ben" with a "score" of "1"
    When the host stops rehearsing
    And the host starts a game from the programme
    And "Alice" and "Bob" have asked to join
    And the host lets everyone in
    And the host shows a buzzer
    And "Bob" buzzes
    Then the host sees that "Bob" buzzed first
    When the host clears the screens
    Then every player sees that "Bob" has 1 point

  Scenario: A host tries out a live room on their own with pretend players
    Given a host has created a game called "Solo test"
    When the host adds 2 pretend players
    And the host shows a buzzer
    And pretend player "Ben" buzzes
    Then the host sees that "Ben" buzzed first

  Scenario: Experiments with a programme can always be taken back
    Given a host has a new programme called "Trials"
    When the host adds the example rule "Point for the buzz winner"
    And the host undoes "add rule Point for the buzz winner"
    Then the programme has no rule "Point for the buzz winner"
    When the host redoes "add rule Point for the buzz winner"
    And the programme editor is reloaded without saving
    Then the host is told unsaved changes were picked up
    And captured as "recovered"
    And the programme has the rule "Point for the buzz winner"
    When the host saves the programme
    And the host goes back to the first version
    And captured as "versions"
    Then the programme has no rule "Point for the buzz winner"
    When the host undoes "go back to"
    Then the programme has the rule "Point for the buzz winner"
